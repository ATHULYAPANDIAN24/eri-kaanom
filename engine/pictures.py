"""Satellite photos of the whole city as map tiles (web map squares, 1024 px, WebP)."""
import io
import math

import numpy as np
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.transform import from_bounds as grid_for, from_origin
from rasterio.warp import reproject

from . import area, sentinel
from .webmap import DEEPEST, HALF, SHALLOWEST, SIZE, pixel


def tile_range(z):
    west, south, east, north = area.degrees_box()
    side = 2 ** z
    col = lambda lon: int((lon + 180) / 360 * side)
    row = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * side)
    return range(col(west), col(east) + 1), range(row(north), row(south) + 1)


def balance(photo):
    """Same brightness for every date: stretch each colour between its own 1st and 98.5th percentile."""
    land = photo[:, ::7, ::7].reshape(3, -1)
    land = land[:, land.max(0) > 0]
    low, high = np.percentile(land, 1, 1), np.percentile(land, 98.5, 1)
    out = (photo.astype(np.float32) - low[:, None, None] * .8) / (high - low * .8)[:, None, None]
    return (np.clip(out, 0, 1) ** .82 * 254 + 1).astype(np.uint8)


def tiles(folders, quality=58):
    """Yield (path, bytes) for every tile of one satellite pass."""
    photo = sentinel.read(folders, 'TCI', 10)
    empty = photo.max(0) == 0
    photo = balance(photo)
    photo[:, empty] = 0
    cols, rows = tile_range(DEEPEST)
    span = 2 * HALF / 2 ** DEEPEST
    big = np.zeros((3, len(rows) * SIZE, len(cols) * SIZE), np.uint8)
    box = (-HALF + cols[0] * span, HALF - (rows[-1] + 1) * span, -HALF + (cols[-1] + 1) * span, HALF - rows[0] * span)
    reproject(photo, big, src_transform=from_origin(area.X0, area.Y1, 10, 10), src_crs=area.EPSG,
              dst_transform=grid_for(*box, big.shape[2], big.shape[1]), dst_crs=3857, resampling=Resampling.bilinear, num_threads=2)
    level = Image.fromarray(big.transpose(1, 2, 0))
    for z in range(DEEPEST, SHALLOWEST - 1, -1):
        shrink = 2 ** (DEEPEST - z)
        cs, rs = tile_range(z)
        # line the picture up with this level's own tile edges
        left, top = cols[0] / shrink - cs[0], rows[0] / shrink - rs[0]
        page = Image.new('RGB', (len(cs) * SIZE, len(rs) * SIZE))
        small = level.resize((level.width // shrink, level.height // shrink), Image.LANCZOS) if shrink > 1 else level
        page.paste(small, (round(left * SIZE), round(top * SIZE)))
        for i, r in enumerate(rs):
            for j, c in enumerate(cs):
                tile = page.crop((j * SIZE, i * SIZE, (j + 1) * SIZE, (i + 1) * SIZE))
                if tile.getbbox():
                    out = io.BytesIO()
                    tile.save(out, 'WEBP', quality=quality, method=4)
                    yield f'{z}/{c}/{r}.webp', out.getvalue()


def save(folders, folder, quality=58):
    count = size = 0
    for path, data in tiles(folders, quality):
        target = folder / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        count, size = count + 1, size + len(data)
    return count, size


def crop(folder, box, out=300, least=60):
    """A square photo around `box` (west, south, east, north), cut from saved tiles. Returns (image, to_xy)."""
    (x0, y0), (x1, y1) = pixel(box[0], box[3]), pixel(box[2], box[1])
    half = max(x1 - x0, y1 - y0, least) * .75
    left, top = (x0 + x1) / 2 - half, (y0 + y1) / 2 - half
    page = Image.new('RGB', (math.ceil(2 * half) + 1,) * 2)
    for c in range(int(left // SIZE), int((left + 2 * half) // SIZE) + 1):
        for r in range(int(top // SIZE), int((top + 2 * half) // SIZE) + 1):
            tile = folder / f'{DEEPEST}/{c}/{r}.webp'
            if tile.exists():
                page.paste(Image.open(tile), (round(c * SIZE - left), round(r * SIZE - top)))
    scale = out / page.width
    return page.resize((out, out), Image.BICUBIC), lambda lon, lat: tuple(scale * (a - b) for a, b in zip(pixel(lon, lat), (left, top)))


def pair(photos, then, now, shape, target):
    """Before and after of one spot, side by side, with its edge drawn on both."""
    w, s, e, n = shape.bounds
    sheet = Image.new('RGB', (604, 300), 'white')
    for i, day in enumerate((then, now)):
        view, xy = crop(photos / day, (w, s, e, n))
        pen = ImageDraw.Draw(view)
        for part in getattr(shape, 'geoms', [shape]):
            pen.line([xy(*p[:2]) for p in part.exterior.coords], fill=(255, 226, 40), width=3)
        sheet.paste(view, (i * 304, 0))
    target.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(target, 'WEBP', quality=62)
