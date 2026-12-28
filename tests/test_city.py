"""The 3D city's data: first years, the byte formats the page reads, and how a lake empties."""
import numpy as np
import pytest
import shapely

from engine import area, basins, city, publish, state
from engine.rules import HARD, SOFT, WATER


def test_the_first_year_of_a_building():
    presence = np.array([
        [.9, .9, .9, .9, .9, .9, .9, .9],          # always there
        [.0, .0, .1, .0, .9, .8, .9, .9],          # from 2020
        [.0, .0, .0, .0, .0, .0, .0, .9],          # new in the last year
        [.8, .1, .9, .9, .9, .9, .9, .9],          # one bad look does not make it new
        [.1, .0, .1, .2, .1, .0, .1, .1]])         # nothing was ever seen here
    when, never = city.first_year(presence)
    assert [city.YEARS[w] for w in when[:4]] == [2016, 2020, 2023, 2016] and never.tolist() == [False] * 4 + [True]
    assert city.year_code(when[:4]).tolist() == [17, 20, 23, 17]


def read_square(data):
    """The page's reader (web/builder.js) once more, in Python: [(corners, year, height, lake)]."""
    assert data[:4] == b'ERI1'
    n, m = np.frombuffer(data, '<u4', 2, 4)
    at, take = 12, []
    for kind, count in (('<i2', 2 * n), ('<u2', 2 * m), ('u1', n), ('u1', n), ('u1', n)):
        part = np.frombuffer(data, kind, count, at)
        take.append(part)
        at += part.nbytes
    first, pairs, count, years, heights = take
    steps, lake = np.frombuffer(data, 'i1', offset=at).reshape(-1, 2), dict(pairs.reshape(-1, 2).tolist())
    out, k, count = [], 0, count.tolist()
    first = first.reshape(-1, 2).astype(int)
    for i in range(n):
        ring = np.cumsum(np.vstack([first[i], steps[k:k + count[i] - 1]]), 0)
        k += count[i] - 1
        out.append((ring.tolist(), int(years[i]), int(heights[i]), lake.get(i, 0)))
    assert k == len(steps)
    return out


def test_a_square_of_buildings_comes_back_as_it_went_in():
    small, long = np.array([[10, 10], [30, 10], [30, 40]]), np.array([[-5, 4000], [900, 4000], [900, 4100], [-5, 4100]])
    back = read_square(city.pack([small, long], [17, 23], [6, 40], [(1, 88)]))
    assert back[0] == (small.tolist(), 17, 6, 0)
    ring, *rest = back[1]                          # a 905-step wall goes in pieces, its corners stay
    assert rest == [23, 40, 88] and all(corner in ring for corner in long.tolist()) and np.abs(np.diff(ring, axis=0)).max() <= 127


def test_buildings_land_in_their_own_square():
    lon, lat = np.array([80.2341, 80.1]), np.array([13.0418, 12.9])
    rings = shapely.box(lon, lat, lon + 1e-4, lat + 1e-4)
    made = {(c, r): read_square(data) for c, r, data in city.squares(rings, np.array([17, 21]), np.array([8, 9]), np.array([0, 5], np.uint16))}
    col, row = city.on_square(lon, lat)
    assert set(made) == {(int(c), int(r)) for c, r in zip(col, row)}
    ring, *facts = made[int(col[1]), int(row[1])][0]
    assert facts == [21, 9, 5]
    assert np.abs((np.array(ring).mean(0) / city.UNITS + [int(col[1]), int(row[1])]) - city.on_square(80.10005, 12.90005)).max() < 1e-3


def test_a_lake_traced_from_the_yearly_map():
    """A shed 20 m by 10 m that appears in 2021 becomes one straight box with that year; a speck does not count."""
    seen = {y: (np.full((60, 60), 12, np.uint8), np.zeros((60, 60), np.uint8)) for y in city.YEARS}
    for y in range(2021, 2024):
        seen[y][1][20:30, 15:35] = 240
        seen[y][1][50:52, 50:52] = 240
    made = city.trace(shapely.box(0, 0, 60, 60), (0, 0, 60, 60), seen, 7)
    assert len(made) == 1
    shape, year, height, lake = made[0]
    assert shape.equals(shapely.box(15, 30, 35, 40)) and (year, height, lake) == (21, 12, 7)


def test_streets_are_a_vector_tile_the_map_can_read():
    data = city.vector_square([(np.array([[0, 0], [100, -50]]), 5, 'Gandhi Street'), (np.array([[7, 7], [9, 7], [9, 20]]), 2, '')])

    def varint(b, at):
        n = shift = 0
        while True:
            n |= (b[at] & 127) << shift
            at, shift = at + 1, shift + 7
            if b[at - 1] < 128:
                return n, at

    def fields(b):
        at, out = 0, []
        while at < len(b):
            key, at = varint(b, at)
            size, at = varint(b, at)
            if key & 7 == 2:
                out.append((key >> 3, b[at:at + size]))
                at += size
            else:
                out.append((key >> 3, size))
        return out

    def numbers(b):
        at, out = 0, []
        while at < len(b):
            n, at = varint(b, at)
            out.append(n)
        return out
    (_, layer), = fields(data)
    parts = fields(layer)
    assert (1, b'streets') in parts and (15, 2) in parts and (5, city.UNITS) in parts
    keys, values = [v for k, v in parts if k == 3], [fields(v)[0][1] for k, v in parts if k == 4]
    roads = [dict(fields(v)) for k, v in parts if k == 2]
    back = lambda n: (n >> 1) ^ -(n & 1)
    first = numbers(roads[0][4])
    assert first[0] == 1 << 3 | 1 and first[3] == 1 << 3 | 2 and [back(n) for n in first[1:3] + first[4:]] == [0, 0, 100, -50]
    marks = numbers(roads[0][2])
    assert {keys[k]: values[v] for k, v in zip(marks[::2], marks[1::2])} == {b'rank': 5, b'name': b'Gandhi Street'}
    assert len(numbers(roads[1][2])) == 2                                     # a street without a name carries only its rank


def test_the_year_ground_turned_hard():
    look = lambda *rows: np.array(rows, np.uint8)
    seasons = {2018: look([WATER, WATER, HARD, WATER]), 2019: look([WATER, HARD, HARD, SOFT]), 2020: look([HARD, WATER, HARD, SOFT]),
               2021: look([HARD, SOFT, HARD, WATER]), 2022: look([HARD, HARD, HARD, HARD])}
    hard, new = np.ones((1, 4), bool), look([0, 0, 0, 1]).astype(bool)
    runs = publish.turned(seasons, hard, new)
    years = {int(c): int(y) for r, c0, n, y in runs for c in range(c0, c0 + n)}
    assert years == {0: 2020, 1: 2022, 2: 2018, 3: 2022}                     # one odd look in 2019 does not count; a new alarm is always this season
    assert len(publish.turned(seasons, np.zeros((1, 4), bool), new)) == 0


def test_a_lake_empties_towards_the_place_that_stays_wet():
    box = (80.2, 13.0, 80.21, 13.01)
    often = np.zeros((area.ROWS, area.COLS), np.uint8)
    row, col = area.cell_of(80.2085, 13.0085)                                # deep water in the north-east corner
    often[row - 12:row + 12, col - 12:col + 12] = 100
    picture = basins.basin(shapely.box(*box), often, box)
    high, wide = np.unravel_index(picture.argmax(), picture.shape)
    assert high < picture.shape[0] / 3 and wide > picture.shape[1] * 2 / 3
    share = [(picture > 255 * (1 - s)).mean() for s in (.25, .5, .75)]       # the page's rule paints exactly the measured share
    assert np.allclose(share, (.25, .5, .75), atol=.02)


def test_lakes_on_one_sheet_do_not_overlap():
    rng = np.random.default_rng(4)
    pictures = [np.full((h, w), i % 250 + 1, np.uint8) for i, (h, w) in enumerate(rng.integers(14, 180, (60, 2)))]
    page, place = basins.sheet(pictures)
    assert page.shape[1] == basins.WIDTH
    for picture, (x, y, w, h) in zip(pictures, place):
        assert np.array_equal(page[y:y + h, x:x + w], picture)


def test_the_real_files_fit_together():
    """Every square on the list exists, holds only real lakes, and the ground that turned hard lies on the map."""
    listed = state.read_web('city.json')
    files = {p.stem: p for p in (state.WEB / 'city').glob('*.bin')}
    assert set(files) == set(listed['squares']) and listed['units'] == city.UNITS and listed['zoom'] == city.SQUARE
    ids = {f['id'] for f in state.read_web('lakes.json')}
    count = 0
    for name in sorted(files)[::12]:
        found = read_square(files[name].read_bytes())
        count += len(found)
        assert all(17 <= y <= 23 and 5 <= h <= 250 and (lake == 0 or lake in ids) for _, y, h, lake in found)
    assert count > 50_000
    west, south, east, north = area.degrees_box()
    for c, r in ((c, r) for c, r in (map(int, name.split('-')) for name in files)):
        assert (state.WEB / 'streets' / f'{c}-{r}.pbf').exists()
    at = state.read_web('basins.json')
    assert {int(k) for k in at['at']} == ids
    raw = (state.WEB / 'turned.bin').read_bytes()
    n = int(np.frombuffer(raw, '<u4', 1, 4)[0])
    box = np.frombuffer(raw, '<f8', 4, 8)
    assert raw[:4] == b'ERI2' and len(raw) == 40 + 9 * n and box[0] < box[2] and box[1] < box[3]
    assert box[0] == pytest.approx((west + 180) / 360, abs=1e-6) and box[2] == pytest.approx((east + 180) / 360, abs=1e-6)
    years = np.frombuffer(raw, 'u1', offset=40 + 8 * n)
    assert years.min() >= 17 and years.max() <= int(state.read_web('status.json')['season'][:4]) - 2000
