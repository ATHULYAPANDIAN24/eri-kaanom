"""What was here before: 38 years of water (JRC, 1984-2021) and yearly land maps (Impact Observatory, 2017-)."""
import re

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

from . import area

WATER_SEEN = '/vsicurl/https://storage.googleapis.com/global-surface-water/downloads2021/occurrence/occurrence_80E_20Nv1_4_2021.tif'
LAND = 'https://io-10m-annual-lulc.s3.us-west-2.amazonaws.com/'
BUILT = 7
GRID = from_origin(area.X0, area.Y1, area.CELL, area.CELL)


def water_seen():
    """Of the clear looks from 1984 to 2021, the percent that showed water. 0 = never."""
    with rasterio.open(WATER_SEEN) as src, WarpedVRT(src, crs=area.EPSG, transform=GRID, width=area.COLS, height=area.ROWS,
                                                     resampling=Resampling.nearest) as view:
        seen = view.read(1)
    seen[seen > 100] = 0
    return seen


def land_years():
    page = requests.get(LAND, params={'list-type': 2, 'prefix': '44P_'}, timeout=40)
    page.raise_for_status()
    return sorted(int(y) for y in set(re.findall(r'<Key>44P_(\d{4})\.tif</Key>', page.text)))


def built(year):
    """True where that year's land map says buildings."""
    with rasterio.open(f'/vsicurl/{LAND}44P_{year}.tif') as src:
        return src.read(1, window=from_bounds(*area.BOUNDS, src.transform), out_shape=(area.ROWS, area.COLS),
                        boundless=True, fill_value=0) == BUILT
