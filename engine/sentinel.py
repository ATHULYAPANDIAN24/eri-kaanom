"""Sentinel-2 images from the free AWS open-data bucket: which passes exist, and how to read a window.

Chennai lies across two image squares, 44PLV (west) and 44PMV (east). Every pass that covers the
east square also covers the west one, so a date is one full picture of the map area.
"""
import concurrent.futures as cf
import os
import re

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from . import area

BUCKET = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/'
EAST, WEST = 'MV', 'LV'

os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '1')

_web = requests.Session()


def _folders(square, year, month):
    prefix = f'sentinel-s2-l2a-cogs/44/P/{square}/{year}/{month}/'
    reply = _web.get(BUCKET, params={'list-type': 2, 'delimiter': '/', 'prefix': prefix}, timeout=40)
    reply.raise_for_status()
    return re.findall(r'<Prefix>(sentinel[^<]+_L2A/)</Prefix>', reply.text)


def passes(months):
    """{'2026-12-25': {'MV': folder, 'LV': folder}} for the given (year, month) pairs."""
    jobs = [(sq, y, m) for sq in (EAST, WEST) for y, m in months]
    with cf.ThreadPoolExecutor(16) as pool:
        found = [p for part in pool.map(lambda j: _folders(*j), jobs) for p in part]
    out = {}
    for folder in sorted(found):                       # a later copy of the same pass replaces an earlier one
        name = folder.rstrip('/').split('/')[-1]
        day = name.split('_')[2]
        out.setdefault(f'{day[:4]}-{day[4:6]}-{day[6:]}', {})[name.split('_')[1][3:]] = folder
    return {d: s for d, s in sorted(out.items()) if EAST in s and WEST in s}


def read(folder_pair, band, cell=10, dtype=None, how=Resampling.nearest):
    """One band over the whole map area, at `cell` metres. Cells no image covers stay 0."""
    rows, cols = area.ROWS * area.CELL // cell, area.COLS * area.CELL // cell
    out = None
    for square in (WEST, EAST):
        with rasterio.open(f'/vsicurl/{BUCKET}{folder_pair[square]}{band}.tif') as src:
            left, right = max(area.X0, src.bounds.left), min(area.X1, src.bounds.right)
            if left >= right:
                continue
            left = area.X0 + int(np.ceil((left - area.X0) / cell)) * cell
            right = area.X0 + int((right - area.X0) // cell) * cell
            shape = (src.count, rows, int((right - left) // cell))
            part = src.read(window=from_bounds(left, area.Y0, right, area.Y1, src.transform), out_shape=shape, resampling=how)
            if out is None:
                out = np.zeros((src.count, rows, cols), dtype or part.dtype)
            c0 = int((left - area.X0) // cell)
            seen = part.max(0) > 0
            out[:, :, c0:c0 + shape[2]][:, seen] = part[:, seen]
    return out if out.shape[0] > 1 else out[0]
