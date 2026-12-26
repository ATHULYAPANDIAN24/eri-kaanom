"""What people can type into the search box: areas, streets and well-known places (lakes come from lakes.json)."""
import collections

import numpy as np
import pyarrow.compute as pc
from shapely import wkb

from . import area, lakes, overture

PLACES = {                                     # Overture place type -> plain word shown under the name
    'college_university': 'college', 'school': 'school', 'high_school': 'school', 'elementary_school': 'school',
    'middle_school': 'school', 'hospital': 'hospital', 'train_station': 'station', 'metro_station': 'station',
    'bus_station': 'bus stand', 'condominium': 'flats', 'apartment_building': 'flats',
    'apartment': 'flats', 'housing_authority': 'flats', 'real_estate_developer': 'builder', 'park': 'park',
    'shopping_mall': 'mall', 'hindu_place_of_worship': 'temple', 'hindu_temple': 'temple', 'mosque': 'mosque',
    'muslim_place_of_worship': 'mosque', 'stadium_arena': 'stadium', 'corporate_or_business_office': 'office',
    'information_technology_company': 'office', 'software_development': 'office', 'movie_theater': 'cinema',
}


def areas(rows):
    """(name, tamil, x, y, well known) for every town, village and neighbourhood."""
    out = {}
    for r in rows:
        en, ta = lakes.names(r['names'])
        shape = wkb.loads(r['geometry'])
        if r['subtype'] in ('locality', 'neighborhood', 'macrohood', 'microhood', 'borough') and (en or ta):
            x, y = area.to_metres(shape.centroid.x, shape.centroid.y)
            if area.X0 <= x < area.X1 and area.Y0 <= y < area.Y1:
                out.setdefault((en or ta, round(x / 1500), round(y / 1500)), 
                               (en or ta, ta, x, y, r['subtype'] != 'neighborhood' or bool(ta)))
    return list(out.values())


def labels(rows):
    """Area names to print on the photo: [name, tamil, lat, lon, 1 for towns and big areas, 2 for the rest]."""
    out = {}
    for r in rows:
        en, ta = lakes.names(r['names'])
        rank = {'locality': 1, 'borough': 1, 'macrohood': 2}.get(r['subtype'])
        if rank and en and not lakes.NOT_AN_AREA.search(en):
            c = wkb.loads(r['geometry']).centroid
            out.setdefault(en, [en, ta, round(c.y, 4), round(c.x, 4), rank])
    return sorted(out.values(), key=lambda a: (a[4], not a[1], a[0]))


def nearest(points):
    xs, ys = np.array([p[2] for p in points]), np.array([p[3] for p in points])
    return lambda x, y: points[int(np.argmin((xs - x) ** 2 + (ys - y) ** 2))][0]


def index(area_list, release=None):
    """[[name, tamil, kind, lat, lon, near], ...]"""
    near = nearest(area_list)
    entry = lambda name, ta, kind, x, y, by: [name, ta, kind, *[round(v, 5) for v in reversed(area.to_degrees(x, y))], by]
    out = [entry(n, ta, 'area', x, y, '') for n, ta, x, y, _ in area_list]

    streets = collections.defaultdict(list)
    for r in overture.rows('transportation', 'segment', ['geometry', 'names'], (pc.field('subtype') == 'road')
                           & pc.is_valid(pc.field('names', 'primary')), release):
        middle = wkb.loads(r['geometry']).interpolate(.5, normalized=True)
        x, y = area.to_metres(middle.x, middle.y)
        if area.X0 <= x < area.X1 and area.Y0 <= y < area.Y1:
            en, ta = lakes.names(r['names'])
            streets[en or ta, ta, near(x, y)].append((x, y))
    for (name, ta, by), pts in streets.items():
        x, y = sorted(pts)[len(pts) // 2]
        out.append(entry(name, ta, 'street', x, y, by))

    seen = set()
    for r in overture.rows('places', 'place', ['geometry', 'names', 'taxonomy', 'confidence'], pc.field('confidence') >= .8, release):
        kind = PLACES.get((r['taxonomy'] or {}).get('primary'))
        en, ta = lakes.names(r['names'])
        if not kind or not (en or ta) or len(en) > 60:
            continue
        p = wkb.loads(r['geometry'])
        x, y = area.to_metres(p.x, p.y)
        by = near(x, y)
        if area.X0 <= x < area.X1 and area.Y0 <= y < area.Y1 and (en or ta, by) not in seen:
            seen.add((en or ta, by))
            out.append(entry(en or ta, ta, kind, x, y, by))
    return out
