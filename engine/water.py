"""How much of each lake is open water on one satellite pass."""
import concurrent.futures as cf
import statistics

import numpy as np
import rasterio

from . import photos, sentinel


def shares(folders, lake20, count):
    """{lake number: percent under water} for lakes that were at least 70% cloud-free. Works on 20 m cells."""
    green = sentinel.read(folders, 'B03', 20).astype(np.float32)
    swir = sentinel.read(folders, 'B11', 20).astype(np.float32)
    clear = ~np.isin(sentinel.read(folders, 'SCL', 20), photos.CLOUD) & (green > 0)
    wet = clear & ((green - swir) / (green + swir + 1) > .05)
    total = lambda m: np.bincount(lake20[m], minlength=count + 1)
    cells, seen, water = total(lake20 >= 0), total(clear), total(wet)
    return {i: round(100 * float(water[i]) / float(seen[i])) for i in range(1, count + 1)
            if cells[i] >= 25 and seen[i] >= .7 * cells[i]}           # 25 cells of 20 m = 1 ha


def many(found, lake20, count):
    """shares() for several passes at once: {day: {lake number: percent}}. A broken pass is left out."""
    def one(day):
        try:
            return day, shares(found[day], lake20, count)
        except rasterio.errors.RasterioError as problem:
            print('skipped', day, problem)
            return day, None
    with cf.ThreadPoolExecutor(8) as pool:
        return {d: s for d, s in pool.map(one, sorted(found)) if s is not None}


def usual(series, day, years_back=9):
    """Median percent in the same month of earlier years, or None with fewer than four of them."""
    past = [v for m, v in series.items() if v is not None and m[5:] == day[5:7] and m[:4] < day[:4] and int(m[:4]) >= int(day[:4]) - years_back]
    return round(statistics.median(past)) if len(past) >= 4 else None
