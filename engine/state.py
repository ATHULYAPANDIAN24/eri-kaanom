"""What the engine remembers between runs. Everything is a small file under state/."""
import json
import os
from pathlib import Path

import numpy as np

ROOT = Path(os.environ.get('ERI_HOME') or Path(__file__).resolve().parent.parent)
STATE, WEB = ROOT / 'state', ROOT / 'web' / 'data'


def read(name, default=None):
    path = STATE / name
    return json.loads(path.read_text()) if path.exists() else default


def read_web(name, default=None):
    path = WEB / name
    return json.loads(path.read_text()) if path.exists() else default


def write(path, value, one_per_line=False):
    """JSON file, replaced in one step so a crash never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    dump = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    text = '[\n' + ',\n'.join(map(dump, value)) + '\n]\n' if one_per_line else dump(value) + '\n'
    temp = path.with_suffix(path.suffix + '.part')
    temp.write_text(text)
    temp.replace(path)


class Cells:
    """The 10 m cells that belong to a lake, and the levels seen on them in each part of the year."""

    def __init__(self, lake_grid):
        self.lake = lake_grid
        self.where = lake_grid > 0

    @classmethod
    def load(cls):
        return cls(np.load(STATE / 'lakes.npz')['lake'])

    def save(self):
        STATE.mkdir(exist_ok=True)
        np.savez_compressed(STATE / 'lakes.npz', lake=self.lake)

    def save_part(self, part, levels, days):
        folder = STATE / 'parts'
        folder.mkdir(exist_ok=True)
        np.savez_compressed(folder / f'{part}.npz', level=levels[self.where], days=np.array(days))

    def part(self, part):
        """(level grid, days used), or (None, []) if that part was never read."""
        path = STATE / 'parts' / f'{part}.npz'
        if not path.exists():
            return None, []
        saved = np.load(path)
        grid = np.zeros(self.where.shape, np.uint8)
        grid[self.where] = saved['level']
        return grid, [str(d) for d in saved['days']]

    def parts(self, name):
        return sorted(p.stem for p in (STATE / 'parts').glob(f'*-{name}.npz'))

    def hectares(self, mask, count):
        """Hectares of `mask` in every lake; index 0 is unused."""
        return np.bincount(self.lake[mask & self.where], minlength=count + 1) * area_ha()


def area_ha():
    from . import area
    return area.CELL ** 2 / 10_000
