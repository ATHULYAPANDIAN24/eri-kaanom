"""Clear photos for one part of the year, joined into one cloud-free picture.

The year has three parts: 'wet' (Nov-Mar, after the monsoon, when lakes are full), 'dry' (Apr-Jun)
and 'mid' (Jul-Oct). '2026-wet' starts in November 2026.
"""
import concurrent.futures as cf
import datetime as dt
import warnings

import numpy as np
import rasterio

from . import detector, sentinel

CLOUD = (0, 1, 3, 8, 9, 10)                    # Sentinel-2's own labels: no data, cloud shadow, cloud, haze
HAZY = .35                                     # above this cloud share, water levels are not trusted
SEASONS = {'wet': (11, 12, 1, 2, 3), 'dry': (4, 5, 6), 'mid': (7, 8, 9, 10)}


def part_of(day):
    """'2026-12-25' -> '2026-wet'; January to March belong to the wet part that began the year before."""
    y, m = int(day[:4]), int(day[5:7])
    name = next(k for k, months in SEASONS.items() if m in months)
    return f'{y - 1 if name == "wet" and m <= 3 else y}-{name}'


def months_of(part):
    y, name = int(part[:4]), part[5:]
    return [(y + (name == 'wet' and m <= 3), m) for m in SEASONS[name]]


def passes(part, today=None):
    today = (today or dt.date.today()).isoformat()
    months = [m for m in months_of(part) if f'{m[0]}-{m[1]:02d}' <= today[:7]]
    return sentinel.passes(months) if months else {}


def cloud_share(folders):
    """0-1. A pass whose files are missing or broken counts as fully clouded, so it is never used."""
    try:
        return float(np.isin(sentinel.read(folders, 'SCL', 160), CLOUD).mean())
    except rasterio.errors.RasterioError:
        return 1.0


def clearest(found, best=4, limit=.8):
    """The `best` passes with the least cloud over the city: {day: cloud share}, in date order."""
    with cf.ThreadPoolExecutor(12) as pool:
        clouds = dict(zip(found, pool.map(cloud_share, found.values())))
    top = sorted((c, d) for d, c in clouds.items() if c <= limit)[:best]
    return {d: round(c, 3) for c, d in sorted(top, key=lambda t: t[1])}


def join(found, days):
    """Middle value of the four colour bands over the chosen days, clouds left out. 0 = never clear.
    One band at a time and in strips of rows, so the job fits in a 3 GB machine."""
    with cf.ThreadPoolExecutor(6) as pool, warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)          # cells that were never clear stay 0
        masks = list(pool.map(lambda d: np.isin(sentinel.read(found[d], 'SCL', 20), CLOUD), days))
        out = np.zeros((len(detector.BANDS), 2 * masks[0].shape[0], 2 * masks[0].shape[1]), np.uint16)
        for k, band in enumerate(detector.BANDS):
            reads = list(pool.map(lambda d: sentinel.read(found[d], band, 10), days))
            for top in range(0, out.shape[1], detector.STRIP):
                rows = slice(top, top + detector.STRIP)
                hidden = np.stack([m[top // 2:(top + detector.STRIP) // 2] for m in masks]).repeat(2, 1).repeat(2, 2)
                stack = np.stack([r[rows] for r in reads]).astype(np.float32)
                stack[hidden | (stack == 0)] = np.nan
                out[k, rows] = np.nan_to_num(np.nanmedian(stack, 0))
    return out
