"""Was there a lake here? The answer web/check.js gives on the phone, for the web API. tests/test_ask.py holds the two together."""
import functools

import numpy as np
import shapely
from PIL import Image

from . import area, state, webmap

SEEN, CLOSE, REACH = 5, 150, 1500              # looks in 100, metres, metres


@functools.lru_cache(1)
def book():
    """Everything needed to answer, read once: lakes, their outlines on the 10 m grid, and the old-water picture."""
    facts = state.read_web('lakes.json')
    shapes = {f['id']: shapely.geometry.shape(f['geometry']) for f in state.read_web('outlines.json')['features']}
    flat = [shapely.transform(shapes[f['id']], lambda p: np.column_stack(area.to_metres(p[:, 0], p[:, 1]))) for f in facts]
    return facts, shapely.STRtree(flat), np.asarray(Image.open(state.WEB / 'ground.png'))[..., 0], state.read_web('ground.json')


def covers(lat, lon):
    return area.cell_of(lon, lat) is not None


def water_seen(lat, lon):
    """Highest share of clear looks, 1984 to 2021, with water within one square of the spot."""
    _, _, seen, frame = book()
    col, row = (int(v * 2 ** (frame['z'] - webmap.DEEPEST) * 256 / webmap.SIZE) for v in webmap.pixel(lon, lat))
    r, c = row - frame['top'], col - frame['left']
    return int(seen[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2].max(initial=0))


def nearest(lat, lon):
    """(lake, metres) of the closest outline within 1.5 km; inside several, the smallest one."""
    facts, tree, _, _ = book()
    here = shapely.Point(area.to_metres(lon, lat))
    found = [(float(tree.geometries[i].distance(here)), facts[i]['ha'], int(i)) for i in tree.query(here, 'dwithin', REACH)]
    if not found:
        return None, None
    metres, _, i = min(found)
    return facts[i], metres


def spot(lat, lon):
    seen, (lake, metres) = water_seen(lat, lon), nearest(lat, lon)
    answer = 'inside' if metres == 0 else 'water' if seen >= SEEN else 'close' if metres is not None and metres <= CLOSE else 'none'
    return {'answer': answer, 'water_seen': seen, 'metres': None if metres is None else round(metres), 'lake': lake}
