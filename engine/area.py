"""The map area and its grid.

One cell is 10 m x 10 m, on the same squares Sentinel-2 uses (UTM zone 44 north), so satellite
images and yearly land maps drop in without being redrawn.
"""
from pyproj import Transformer

EPSG = 32644
CELL = 10
X0, Y1 = 393_600, 1_466_100          # top-left corner, in metres
COLS, ROWS = 3_500, 5_320            # 35.0 km x 53.2 km: Chennai and its suburbs
X1, Y0 = X0 + COLS * CELL, Y1 - ROWS * CELL
BOUNDS = (X0, Y0, X1, Y1)

_to_utm = Transformer.from_crs(4326, EPSG, always_xy=True)
_to_deg = Transformer.from_crs(EPSG, 4326, always_xy=True)


def to_metres(lon, lat):
    return _to_utm.transform(lon, lat)


def to_degrees(x, y):
    return _to_deg.transform(x, y)


def cell_of(lon, lat):
    """Row and column of the cell under a point, or None outside the map."""
    x, y = to_metres(lon, lat)
    col, row = int((x - X0) // CELL), int((Y1 - y) // CELL)
    return (row, col) if 0 <= row < ROWS and 0 <= col < COLS else None


def degrees_box():
    """West, south, east, north of a box that holds the whole grid."""
    pts = [to_degrees(x, y) for x in (X0, X1) for y in (Y0, Y1)]
    lon, lat = zip(*pts)
    return min(lon), min(lat), max(lon), max(lat)
