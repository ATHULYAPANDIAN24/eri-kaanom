"""Writes the files the website reads. Everything here is rebuilt from state/, so it can be run again any time."""
import collections
import io
import statistics
from xml.sax.saxutils import escape

import numpy as np
import shapely
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize, shapes
from rasterio.transform import from_bounds as grid_for
from rasterio.warp import reproject

from . import area, lakes, photos, pictures, rules, state, water, webmap

HARD, WATER = rules.HARD, rules.WATER


def on_web_map(grid, z=13):
    """A 10 m grid redrawn on the web map's own squares, so the page can look up a point with plain sums."""
    step = 2 * webmap.HALF / 2 ** z / 256
    west, south, east, north = area.degrees_box()
    x = lambda lon: lon / 180 * webmap.HALF
    y = lambda lat: np.arcsinh(np.tan(np.radians(lat))) / np.pi * webmap.HALF
    left, top = np.floor((x(west) + webmap.HALF) / step), np.floor((webmap.HALF - y(north)) / step)
    cols, rows = int(np.ceil((x(east) - x(west)) / step)) + 1, int(np.ceil((y(north) - y(south)) / step)) + 1
    box = (left * step - webmap.HALF, webmap.HALF - (top + rows) * step, (left + cols) * step - webmap.HALF, webmap.HALF - top * step)
    out = np.zeros((rows, cols), grid.dtype)
    reproject(grid, out, src_transform=lakes.GRID, src_crs=area.EPSG, dst_transform=grid_for(*box, cols, rows), dst_crs=3857,
              resampling=Resampling.nearest)
    return out, {'z': z, 'left': int(left), 'top': int(top), 'cols': cols, 'rows': rows}


def ground(seen, built, lake):
    """ground.png: red = percent of looks with water 1984-2021, green = 255 where there are buildings today.
    old-water.png: a picture layer of the places where both are true."""
    red, frame = on_web_map(seen)
    green, _ = on_web_map(built.astype(np.uint8))
    state.WEB.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.dstack([red, green * 255, np.zeros_like(red)])).save(state.WEB / 'ground.png', optimize=True)
    both = Image.fromarray(((red >= 5) & (green > 0)).astype(np.uint8), 'P')
    both.putpalette([0, 0, 0, 230, 32, 32])
    both.save(state.WEB / 'old-water.png', optimize=True, transparency=0)
    state.write(state.WEB / 'ground.json', frame)


def outline(mask, box):
    """One patch of cells as a map shape. `box` is its bounding slice pair."""
    rows, cols = box
    corner = lakes.from_origin(area.X0 + cols.start * area.CELL, area.Y1 - rows.start * area.CELL, area.CELL, area.CELL)
    parts = [shapely.geometry.shape(s) for s, v in shapes(mask.astype(np.uint8), mask=mask, transform=corner) if v]
    return shapely.geometry.mapping(shapely.set_precision(lakes.to_map(shapely.union_all(parts).simplify(6)), 1e-5))


def spots(cells, mask, least, kind, built_last, first_seen=None):
    """Turn a mask into a list of places with size, position, lake and what the second witness says."""
    from scipy.ndimage import find_objects
    label, keep = rules.patches(mask, least)
    boxes, out = find_objects(label), []
    for i in keep:
        box = boxes[i - 1]
        here = label[box] == i
        r, c = np.nonzero(here)
        mid = np.argmin((r - r.mean()) ** 2 + (c - c.mean()) ** 2)
        row, col = box[0].start + int(r[mid]), box[1].start + int(c[mid])
        lon, lat = area.to_degrees(area.X0 + (col + .5) * area.CELL, area.Y1 - (row + .5) * area.CELL)
        lake = int(statistics.mode(cells.lake[box][here].tolist()))
        out.append({'type': 'Feature', 'geometry': outline(here, box), 'properties': {
            'kind': kind, 'lake': lake, 'ha': round(len(r) * state.area_ha(), 2), 'lat': round(lat, 5), 'lon': round(lon, 5),
            'witness': round(100 * float(built_last[box][here].mean()))}})
    return out


def keep_ids(new, old, today):
    """An alarm keeps its number and first day for as long as it stays within 150 m of where it was."""
    known, taken = [f['properties'] for f in old], set()
    top = max([k['no'] for k in known], default=0)
    for f in new:
        p = f['properties']
        near = [k for k in known if k['no'] not in taken and abs(k['lat'] - p['lat']) < .00136 and abs(k['lon'] - p['lon']) < .00139]
        if near:
            p.update(no=near[0]['no'], since=near[0]['since'])
        else:
            top += 1
            p.update(no=top, since=today)
        taken.add(p['no'])
    return new


def water_facts(count):
    """Per lake: monthly averages, the newest look, and what is usual for that month."""
    looks = {}
    for path in sorted((state.STATE / 'water').glob('*.json')):
        looks.update(state.read(f'water/{path.name}'))
    days = sorted(looks)
    months = [f'{y}-{m:02d}' for y in range(2017, int(days[-1][:4]) + 1) for m in range(1, 13)]
    months = [m for m in months if m <= days[-1][:7]]
    series, now = {}, {}
    for i in range(1, count + 1):
        by_month = collections.defaultdict(list)
        for d in days:
            v = looks[d].get(str(i))
            if v is not None:
                by_month[d[:7]].append(v)
                now[i] = {'day': d, 'share': v}
        if by_month:
            values = {m: round(statistics.mean(by_month[m])) if m in by_month else None for m in months}
            series[i] = list(values.values())
            now[i]['usual'] = water.usual(values, now[i]['day'])
    return months, series, now


def turned(seasons, hard, new):
    """When did each lake cell that is hard ground today turn hard? `seasons`: {year: level grid}, oldest first.

    The year with the fewest contradictions wins: hard looks before it and living looks after it both count against it.
    Cells in `new` are this season's alarms. Returns (row, first column, columns, year) for every run of equal cells.
    """
    years, where = np.array(list(seasons)), np.nonzero(hard)
    looks = np.stack([g[where] for g in seasons.values()], 1)
    is_hard, alive = looks == HARD, rules.alive(looks)
    before = np.pad(np.cumsum(is_hard, 1), ((0, 0), (1, 0)))[:, :-1]             # hard looks before each season
    after = np.cumsum(alive[:, ::-1], 1)[:, ::-1]                                # living looks from it on
    year = np.where(new[where], years[-1], years[np.argmin(before + after, 1)])
    row, col = where
    first = np.r_[True, (np.diff(row) != 0) | (np.diff(col) != 1) | (np.diff(year) != 0)] if len(row) else np.zeros(0, bool)
    at = np.flatnonzero(first)
    return np.column_stack([row[at], col[at], np.diff(np.r_[at, len(row)]), year[at]])


def save_turned(runs):
    """web/data/turned.bin: 'ERI2', number of runs, the map box in web-map units (float64 x 4: west, north, east, south),
    then per run the middle of its left and right end (uint16 x 4, as shares of that box), then its year minus 2000 (uint8)."""
    box = np.array([area.to_degrees(x, y) for x in (area.X0, area.X1) for y in (area.Y0, area.Y1)])
    on = lambda lon, lat: ((lon + 180) / 360, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2)
    (west, north), (east, south) = on(box[:, 0].min(), box[:, 1].max()), on(box[:, 0].max(), box[:, 1].min())
    row, col, long, year = np.asarray(runs).T
    ends = [on(*map(np.asarray, area.to_degrees(area.X0 + c * area.CELL, area.Y1 - (row + .5) * area.CELL))) for c in (col, col + long)]
    share = np.column_stack([v for x, y in ends for v in ((x - west) / (east - west), (y - north) / (south - north))])
    (state.WEB / 'turned.bin').write_bytes(b'ERI2' + np.array([len(row)], '<u4').tobytes() + np.array([west, north, east, south], '<f8').tobytes()
                                           + (share * 65535).round().astype('<u2').tobytes() + (year - 2000).astype(np.uint8).tobytes())


def feed(site, found, names, stamp):
    """Atom feed of alarms, newest first: anyone can follow it with any feed reader."""
    items = sorted((f['properties'] for f in found), key=lambda p: (p['since'], p['no']), reverse=True)[:60]
    entry = lambda p: (f'<entry><id>{site}#spot-{p["no"]}</id><title>{escape(names[p["lake"]])}: {p["ha"]} hectares changed to hard ground</title>'
                       f'<link href="{site}#spot-{p["no"]}"/><updated>{p["since"]}T00:00:00Z</updated></entry>')
    return ('<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"><title>Eri Kaanom: new alarms</title>'
            f'<id>{site}</id><link href="{site}"/><updated>{stamp}</updated>{"".join(map(entry, items))}</feed>\n')


def cells_of(features):
    """The 10 m cells of a list of spots."""
    drawn = [(lakes.to_grid(shapely.geometry.shape(f['geometry'])), 1) for f in features]
    return rasterize(drawn, (area.ROWS, area.COLS), transform=lakes.GRID, dtype=np.uint8).astype(bool) if drawn else np.zeros((area.ROWS, area.COLS), bool)


def before_and_after(features, shots, season):
    """One small picture per spot: the start of that season's year next to the newest clear photo."""
    then = min((d for d in shots if d[:4] == str(int(season[:4]) + 1)), default=shots[0])
    for f in features:
        p, photos_dir = f['properties'], state.ROOT / 'web' / 'photos'
        p['photo'] = [then, shots[-1]]
        target = photos_dir / 'spots' / f'{p["no"]}-{then}-{shots[-1]}.webp'
        if not target.exists():
            for old in target.parent.glob(f'{p["no"]}-*'):
                old.unlink()
            pictures.pair(photos_dir, then, shots[-1], shapely.geometry.shape(f['geometry']), target)


def everything(now, site='./'):
    cells, facts = state.Cells.load(), state.read('lakes.json')
    count, stamp = len(facts), now.strftime('%Y-%m-%dT%H:%M:%SZ')
    unpack = lambda bits: _back(cells, np.unpackbits(bits)[:int(cells.where.sum())].astype(bool))
    saved = np.load(state.STATE / 'land.npz')
    built_first, built_last = unpack(saved['first']), unpack(saved['last'])

    today = photos.part_of(now.date().isoformat())
    wets = [p for p in cells.parts('wet') if p != today]               # finished wet seasons
    levels = {p: cells.part(p)[0] for p in wets}
    first, second, before_last, last = levels[wets[0]], levels[wets[1]], levels[wets[-2]], levels[wets[-1]]
    gone = rules.lost(first, second, before_last, last)

    # New alarms are only raised in the wet months: that is when a living lake cannot look like dry land.
    old_alarms = (state.read('alarms.json') or {'features': []})['features']
    now_part, now_days = cells.part(today)
    mid, _ = cells.part(f'{today[:4]}-mid')
    alarms = old_alarms
    if today.endswith('wet') and now_part is not None and mid is not None:
        found = spots(cells, rules.fresh(first, second, before_last, last, mid, now_part, cells.lake) & ~gone,
                      rules.SMALLEST_ALARM, 'new', built_last)
        alarms = keep_ids(found, old_alarms, max(now_days))
        state.write(state.STATE / 'alarms.json', {'features': alarms})
    losses = spots(cells, gone, rules.SMALLEST_LOSS, 'lost', built_last)
    for n, f in enumerate(losses, 1):
        f['properties'].update(no=10_000 + n, since=wets[-2][:4])

    per_lake = lambda features: np.bincount([f['properties']['lake'] for f in features], weights=[f['properties']['ha'] for f in features], minlength=count + 1) if features else np.zeros(count + 1)
    lost_ha, new_ha = per_lake(losses), per_lake(alarms)
    hard = {p: cells.hectares(levels[p] == HARD, count) for p in wets}
    built_now = rules.built_on(before_last, last, built_last)
    built_ha = cells.hectares(built_now, count)
    seasons = {int(p[:4]): levels[p] for p in wets}
    if now_part is not None:
        seasons[int(today[:4])] = now_part
    raised = cells_of(alarms)
    save_turned(turned(seasons, built_now | cells_of(losses) | raised, raised))
    homes = state.read('homes.json')
    months, series, water_now = water_facts(count)
    out = []
    for f in facts:
        i = f['id']
        out.append({**f, 'status': rules.status(f['ha'], float(built_ha[i]), float(lost_ha[i]), float(new_ha[i])),
                    'hard': [round(float(hard[p][i]), 2) for p in wets], 'built_now': round(float(built_ha[i]), 2),
                    'lost': round(float(lost_ha[i]), 2), 'new': round(float(new_ha[i]), 2),
                    'homes': [homes[y][i - 1] for y in homes], 'water': water_now.get(i)})
    state.write(state.WEB / 'lakes.json', out, one_per_line=True)
    state.write(state.WEB / 'water.json', {'months': months, 'lakes': series})
    shots = sorted(p.name for p in (state.ROOT / 'web' / 'photos').glob('20*'))
    before_and_after(alarms, shots, wets[-1])
    before_and_after(losses, shots, wets[0])
    state.write(state.WEB / 'spots.json', {'type': 'FeatureCollection', 'features': alarms + losses})
    names = {f['id']: f['en'] or f['ta'] or f'{f["kind"].title()} near {f["near"]}' for f in facts}
    (state.WEB / 'feed.xml').write_text(feed(site, alarms, names, stamp))

    log = state.read('log.json', [])
    share = lambda fs: round(sum(f['properties']['ha'] * f['properties']['witness'] for f in fs) / max(sum(f['properties']['ha'] for f in fs), .01))
    state.write(state.WEB / 'status.json', {
        'checked': stamp, 'newest_pass': max(state.read('seen.json') or now_days),
        'season': today, 'season_days': now_days, 'wets': [w[:4] for w in wets], 'home_years': list(homes), 'photos': shots,
        'totals': {'places': count, 'hectares': round(sum(f['ha'] for f in facts)), 'homes': [sum(homes[y]) for y in homes],
                   'lost_places': len(losses), 'lost_ha': round(sum(f['properties']['ha'] for f in losses), 1), 'lost_second_witness': share(losses),
                   'new_places': len(alarms), 'new_ha': round(sum(f['properties']['ha'] for f in alarms), 1),
                   'status': dict(collections.Counter(f['status'] for f in out))},
        'log': log[-30:][::-1]})
    print('published:', collections.Counter(f['status'] for f in out), 'lost', len(losses), round(float(lost_ha.sum()), 1), 'ha, new', len(alarms), round(float(new_ha.sum()), 1), 'ha')


def _back(cells, values):
    grid = np.zeros(cells.where.shape, values.dtype)
    grid[cells.where] = values
    return grid
