"""How every lake empties: one small grey picture per lake, all on one sheet (web/data/basins.png).

A value says how late a spot dries. The page paints water where value > 1 - share, so the blue on the screen is
exactly the share of the lake the satellite measured. Where it retreats to is taken from 38 years of water: spots
that were wet most often dry last. In lakes without that record, the middle dries last.
"""
import numpy as np
import shapely
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy import ndimage

from . import area, state

WIDTH, GAP = 1024, 1
STEP = 12                                      # metres per value, for lakes that fit in LARGEST
SMALLEST, LARGEST = 14, 180


def basin(shape, often, box):
    """`shape` in degrees, `often` = percent of looks with water on the 10 m grid. Returns uint8, 1 = dries first."""
    west, south, east, north = box
    wide, high = (east - west) * 108_500, (north - south) * 110_600
    scale = max(STEP, max(wide, high) / LARGEST)
    cols, rows = (int(np.clip(round(v / scale), SMALLEST, LARGEST)) for v in (wide, high))
    grid = from_bounds(west, south, east, north, cols, rows)
    inside = rasterize([shape], (rows, cols), transform=grid, all_touched=True).astype(bool)
    if not inside.any():
        inside[:] = True
    lon, lat = np.meshgrid(west + (np.arange(cols) + .5) / cols * (east - west), north - (np.arange(rows) + .5) / rows * (north - south))
    x, y = map(np.asarray, area.to_metres(lon, lat))
    r, c = ((area.Y1 - y) / area.CELL).astype(int).clip(0, area.ROWS - 1), ((x - area.X0) / area.CELL).astype(int).clip(0, area.COLS - 1)
    wet = ndimage.gaussian_filter(often[r, c].astype(float), 1) / 100
    middle = ndimage.distance_transform_edt(np.pad(inside, 1))[1:-1, 1:-1]
    score = wet + .35 * middle / middle.max()
    order = np.zeros(inside.sum())
    order[np.argsort(score[inside], kind='stable')] = (np.arange(len(order)) + .5) / len(order)
    out = np.zeros(inside.shape)
    out[inside] = order
    near = ndimage.distance_transform_edt(~inside, return_distances=False, return_indices=True)
    return (out[tuple(near)] * 253 + 1).round().astype(np.uint8)


def sheet(pictures):
    """Pack the pictures in rows, tallest first. Returns (one big picture, [[x, y, width, height]] in the given order)."""
    place, x, y, row = [None] * len(pictures), 0, 0, 0
    for i in sorted(range(len(pictures)), key=lambda i: (-pictures[i].shape[0], -pictures[i].shape[1])):
        h, w = pictures[i].shape[0] + 2 * GAP, pictures[i].shape[1] + 2 * GAP
        if x + w > WIDTH:
            x, y, row = 0, y + row, 0
        place[i] = [x + GAP, y + GAP, w - 2 * GAP, h - 2 * GAP]
        x, row = x + w, max(row, h)
    page = np.zeros((y + row, WIDTH), np.uint8)
    for picture, (x, y, w, h) in zip(pictures, place):
        page[y - GAP:y + h + GAP, x - GAP:x + w + GAP] = np.pad(picture, GAP, mode='edge')
    return page, place


def save():
    cells = state.Cells.load()
    often = np.zeros(cells.where.shape, np.uint8)
    often[cells.where] = np.load(state.STATE / 'land.npz')['seen']
    features = state.read_web('outlines.json')['features']
    shapes = [shapely.geometry.shape(f['geometry']) for f in features]
    page, place = sheet([basin(s, often, s.bounds) for s in shapes])
    Image.fromarray(page).save(state.WEB / 'basins.png', optimize=True)
    state.write(state.WEB / 'basins.json', {'size': [page.shape[1], page.shape[0]], 'at': {f['id']: p for f, p in zip(features, place)}})
    print('basins:', len(place), 'lakes on', page.shape[1], 'x', page.shape[0])
