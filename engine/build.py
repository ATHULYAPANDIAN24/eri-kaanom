"""First-time build. Each step can run on its own, and steps that do not depend on each other can run side by side.

    python -m engine.build places            lakes, areas, streets        (first, the others need it)
    python -m engine.build homes land        buildings by year, old water
    python -m engine.build part 2017-wet     one part of one year
    python -m engine.build water 2017        water in every lake, every clear pass of a year
    python -m engine.build photo 2017-02-10  map tiles of one clear day
    python -m engine.build publish           write the website's data files
    python -m engine.build city streets      the 3D city: every building with its first year, and every street
    python -m engine.build sea basins        the sea's edge, and how each lake empties
"""
import collections
import datetime as dt
import sys

import numpy as np
import shapely

from . import area, basins, buildings, city, detector, history, lakes, photos, pictures, publish, rules, search, sentinel, state, water


def places():
    raw_water, raw_land, raw_areas, release = lakes.fetch()
    area_list = search.areas(raw_areas)
    found = lakes.collect(raw_water, raw_land, area_list)
    state.Cells(lakes.grid(found)).save()
    facts, outlines = [], []
    for f in found:
        lon, lat = area.to_degrees(f['x'], f['y'])
        shape = lakes.to_map(f['shape'].simplify(4))
        facts.append({'id': f['id'], 'en': f['en'], 'ta': f['ta'], 'kind': f['kind'], 'near': f['near'], 'near_ta': f['near_ta'],
                      'ha': round(f['shape'].area / 10_000, 2), 'lat': round(lat, 5), 'lon': round(lon, 5),
                      'box': [round(v, 5) for v in shape.bounds]})
        outlines.append({'type': 'Feature', 'id': f['id'], 'properties': {},
                         'geometry': shapely.geometry.mapping(shapely.set_precision(shape, 1e-5))})
    state.write(state.STATE / 'lakes.json', facts, one_per_line=True)
    state.write(state.WEB / 'outlines.json', {'type': 'FeatureCollection', 'features': outlines})
    state.write(state.WEB / 'search.json', search.index(area_list, release), one_per_line=True)
    state.write(state.WEB / 'areas.json', search.labels(raw_areas), one_per_line=True)
    state.write(state.STATE / 'sources.json', {'overture': release})
    print('places:', len(facts), 'water places')


def homes():
    cells, count = state.Cells.load(), len(state.read('lakes.json'))
    out = {}
    for y in buildings.YEARS:
        n, _ = buildings.year(y)
        out[y] = np.bincount(cells.lake.ravel(), weights=n.ravel(), minlength=count + 1)[1:].round().astype(int).tolist()
        print('homes', y, sum(out[y]))
    state.write(state.STATE / 'homes.json', out)


def land():
    cells, years = state.Cells.load(), history.land_years()
    built = {y: history.built(y) for y in (years[0], years[-1])}
    seen = history.water_seen()
    np.savez_compressed(state.STATE / 'land.npz', years=np.array(list(built)), first=np.packbits(built[years[0]][cells.where]),
                        last=np.packbits(built[years[-1]][cells.where]), seen=seen[cells.where])
    publish.ground(seen, built[years[-1]], cells.lake)
    print('land maps', years[0], years[-1])


def part(name, best=4):
    cells = state.Cells.load()
    found = photos.passes(name)
    days = photos.clearest(found, best)
    bands = photos.join(found, list(days))
    cells.save_part(name, rules.levels(detector.built(bands, cells.where), bands), list(days))
    print(name, days)


def water_year(year):
    lake20, count = state.Cells.load().lake[::2, ::2], len(state.read('lakes.json'))
    found = sentinel.passes([(year, m) for m in range(1, 13)])
    good = photos.clearest(found, 999, photos.HAZY)
    out = water.many({d: found[d] for d in good}, lake20, count)
    state.write(state.STATE / 'water' / f'{year}.json', out)
    print('water', year, len(out), 'passes')


def photo(day):
    found = sentinel.passes([(int(day[:4]), int(day[5:7]))])
    print('photo', day, pictures.save(found[day], state.ROOT / 'web' / 'photos' / day))


if __name__ == '__main__':
    todo = collections.deque(sys.argv[1:])
    while todo:
        step = todo.popleft()
        if step in ('part', 'water', 'photo'):
            value = todo.popleft()
            {'part': part, 'water': lambda v: water_year(int(v)), 'photo': photo}[step](value)
        elif step == 'publish':
            publish.everything(dt.datetime.now(dt.timezone.utc))
        else:
            {'places': places, 'homes': homes, 'land': land, 'basins': basins.save,
             'city': city.save_buildings, 'streets': city.save_streets, 'sea': city.save_sea}[step]()
