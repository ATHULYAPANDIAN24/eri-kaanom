"""Google's Open Buildings 2.5D Temporal: how much of every cell was building, each year 2016 to 2023.

Free, CC BY 4.0. Each source tile is 12.5 km wide with 0.5 m squares; we read it at our 10 m cells.
"""
import concurrent.futures as cf

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from . import area

ROOT = 'https://storage.googleapis.com/open-buildings-temporal-data/v1/'
YEARS = range(2016, 2024)
COUNT, PRESENCE = 1, 3                # bands: buildings per 0.5 m square, how sure it is a building


def tiles(year):
    found = requests.get(f'{ROOT}manifests/3b_EPSG_{area.EPSG}_{year}_06_30.json', timeout=90).json()
    for src in found['tilesets'][0]['sources']:
        a, d = src['affineTransform'], src['dimensions']
        left, top = a['translateX'], a['translateY']
        right, low = left + d['width'] * a['scaleX'], top + d['height'] * a['scaleY']
        if left < area.X1 and right > area.X0 and low < area.Y1 and top > area.Y0:
            yield f'/vsicurl/{ROOT}geotiffs/3{src["uris"][0]}', (left, low, right, top)


def _read(tile):
    url, (left, low, right, top) = tile
    snap = lambda v, base, up: base + int((np.ceil if up else np.floor)((v - base) / area.CELL)) * area.CELL
    box = (max(area.X0, snap(left, area.X0, True)), max(area.Y0, snap(low, area.Y1, True)),
           min(area.X1, snap(right, area.X0, False)), min(area.Y1, snap(top, area.Y1, False)))
    shape = (2, (box[3] - box[1]) // area.CELL, (box[2] - box[0]) // area.CELL)
    with rasterio.open(url) as src:
        got = src.read([COUNT, PRESENCE], window=from_bounds(*box, src.transform), out_shape=shape,
                       resampling=Resampling.average, masked=True).filled(0)
    return (area.Y1 - box[3]) // area.CELL, (box[0] - area.X0) // area.CELL, np.clip(got, 0, None)


def year(y, workers=16):
    """(buildings per cell, chance that the cell is building 0-1) for one year."""
    count = np.zeros((area.ROWS, area.COLS), np.float32)
    presence = np.zeros_like(count)
    with cf.ThreadPoolExecutor(workers) as pool:
        for r, c, (n, p) in pool.map(_read, list(tiles(y))):
            h, w = n.shape
            np.maximum(count[r:r + h, c:c + w], n * 400, out=count[r:r + h, c:c + w])     # 400 squares of 0.5 m in a cell
            np.maximum(presence[r:r + h, c:c + w], p, out=presence[r:r + h, c:c + w])
    return count, presence
