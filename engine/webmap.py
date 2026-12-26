"""The squares every web map uses, and the size of our photo tiles on them."""
import math

HALF = 20037508.342789244                      # half the width of the web map, in its metres
SIZE, DEEPEST, SHALLOWEST = 1024, 12, 9         # folder 12 with 1024 px tiles shows the photo at full detail


def pixel(lon, lat):
    """Position on the deepest level, in pixels from the web map's corner."""
    side = 2 ** DEEPEST * SIZE
    return (lon + 180) / 360 * side, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * side
