"""The list of water places: every lake, tank, pond and marsh on the open map that is 0.2 ha or more."""
import re

import numpy as np
import shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely import wkb

from . import area, overture, tamil

SMALLEST = 2_000                               # square metres
WATER = ('lake', 'reservoir', 'pond', 'water', 'basin', 'oxbow', 'lagoon')
NOT_A_LAKE = re.compile(r'fly ?ash|ash pond|swimming|sewage|treatment|fountain|quarry', re.I)
NOT_AN_AREA = re.compile(r'^ward\b|\d|estate|quarters|campus|industrial|depot|^[A-Z.]{2,}\b|^(?i:tnhb|ntecl)$')
NOT_A_NAME = re.compile(r'(lake|swamp|pond|tank|temple tank|oxidation pond|mangrove plantation|hippopotamus)( \d)?', re.I)
ASH_PONDS = [(13.21876, 80.30087)]             # power station ash, drawn as a reservoir on the open map
KNOWN = [(12.81847, 80.23769, 'Muttukadu Backwater', 'முட்டுக்காடு உப்பங்கழி')]
TAMIL_KIND = {'lake': 'ஏரி', 'pond': 'குளம்', 'marsh': 'சதுப்பு நிலம்'}
GRID = from_origin(area.X0, area.Y1, area.CELL, area.CELL)


def names(raw):
    """(English name, Tamil name) from an Overture names record."""
    raw = raw or {}
    main, other = raw.get('primary') or '', dict(raw.get('common') or [])
    is_tamil = bool(re.search(r'[\u0b80-\u0bff]', main))
    ta = other.get('ta') or (main if is_tamil else '')
    en = other.get('en') or ('' if is_tamil else main)
    ta = ta or tamil.AREAS.get(en, '')
    en = en.title() if en.isupper() else en
    return re.sub(r'\blake\b', 'Lake', en).strip(), ta.strip()


def to_grid(shape):
    return shapely.transform(shape, lambda p: np.column_stack(area.to_metres(p[:, 0], p[:, 1])))


def to_map(shape):
    return shapely.transform(shape, lambda p: np.column_stack(area.to_degrees(p[:, 0], p[:, 1])))


def collect(water, land, areas):
    """Turn raw map rows into our lake records, biggest first. `areas` are (name, tamil, x, y, well known)."""
    found, skip = [], shapely.MultiPoint([area.to_metres(lon, lat) for lat, lon in ASH_PONDS])
    for row in [r for r in water if r['class'] in WATER] + [r for r in land if r['subtype'] in ('wetland', 'protected')]:
        shape = wkb.loads(row['geometry'])
        en, ta = names(row['names'])
        en = '' if NOT_A_NAME.fullmatch(en) else en
        if 'olygon' not in shape.geom_type or NOT_A_LAKE.search(en):
            continue
        shape = shapely.make_valid(to_grid(shape)).intersection(shapely.box(*area.BOUNDS))
        if shape.area < SMALLEST or shape.intersects(skip):
            continue
        for lat, lon, name, tamil in KNOWN:
            if shape.contains(shapely.Point(area.to_metres(lon, lat))):
                en, ta = name, tamil
        middle = shape.representative_point()
        kind = 'marsh' if row['subtype'] in ('wetland', 'protected') else 'pond' if shape.area < 20_000 else 'lake'
        found.append({'src': row['id'], 'en': en, 'ta': ta, 'kind': kind, 'shape': shape, 'x': middle.x, 'y': middle.y,
                      'whole': row['subtype'] == 'protected'})
    # a protected marsh is one place: drop the pieces drawn separately inside it
    for big in [f for f in found if f['whole']]:
        found = [f for f in found if f is big or f['shape'].intersection(big['shape']).area < .8 * f['shape'].area]
    found.sort(key=lambda f: -f['shape'].area)
    tamil_of = {a[0].lower(): a[1] for a in areas if a[1]}
    areas = [a for a in areas if a[4] and not NOT_AN_AREA.search(a[0])]
    ax, ay = np.array([a[2] for a in areas]), np.array([a[3] for a in areas])
    for i, f in enumerate(found, 1):
        near = areas[int(np.argmin((ax - f['x']) ** 2 + (ay - f['y']) ** 2))]
        place = re.sub(r' (lake|eri|tank|pond|marsh)$', '', f['en'], flags=re.I).lower()
        if not f['ta'] and place in tamil_of:
            f['ta'] = f'{tamil_of[place]} {TAMIL_KIND[f["kind"]]}'
        f.update(id=i, near=near[0], near_ta=near[1])
    return found


def grid(found):
    """Lake number of every 10 m cell; 0 is not a lake. A small lake inside a big outline wins."""
    shapes = [(f['shape'], f['id']) for f in found]
    return rasterize(shapes, out_shape=(area.ROWS, area.COLS), transform=GRID, dtype=np.int16)


def fetch():
    cols = ['id', 'geometry', 'names', 'subtype', 'class']
    release = overture.latest_release()
    water = overture.rows('base', 'water', cols, release=release)
    land = [r for r in overture.rows('base', 'land', cols, release=release) if r['subtype'] == 'wetland']
    land += [r for r in overture.rows('base', 'land_use', cols, release=release)
             if r['subtype'] == 'protected' and re.search('marsh|wetland|lake', (r['names'] or {}).get('primary') or '', re.I)]
    return water, land, overture.rows('divisions', 'division', cols, release=release), release
