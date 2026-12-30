"""How far can you trust an alarm? Replays the finished seasons 2022 to 2024 with only the photos of that time,
and asks the newest yearly land map, which others made, whether each alarm ended up as buildings.

    python -m engine.replay            prints the result and writes web/data/proof.json
    python -m engine.replay --strict   the same with a copy of the detector that learned from 2017 only

The detector we use learned from the seasons 2017 and 2023, so it has seen one of the three replayed years. The strict
copy has seen none of them. It needs scikit-learn, 2 GB of photos and about a quarter of an hour.
"""
import functools
import sys

import numpy as np

from . import detector, rules, state

YEARS = (2022, 2023, 2024)


def replay(cells, year, built_last, level=None):
    level = level or (lambda name: cells.part(name)[0])
    first, second = level('2017-wet'), level('2018-wet')
    alarm = rules.fresh(first, second, level(f'{year - 2}-wet'), level(f'{year - 1}-wet'), level(f'{year}-mid'), level(f'{year}-wet'), cells.lake)
    label, keep = rules.patches(alarm, rules.SMALLEST_ALARM)
    came_true = [bool(built_last[label == i].mean() >= .5) for i in keep]
    size = [float((label == i).sum()) * state.area_ha() for i in keep]
    return {'year': year, 'alarms': len(keep), 'came_true': sum(came_true), 'ha': round(sum(size), 1),
            'ha_true': round(sum(s for s, t in zip(size, came_true) if t), 1)}


def learned_from_2017(cells):
    """The levels of any part of any year, seen by a detector that was trained on the 2017 season alone."""
    from . import photos, train

    def bands(name):
        found, days = photos.passes(name), cells.part(name)[1]
        return photos.join(found, days or list(photos.clearest(found)))

    weights, marks = train.train(seasons=(2017, train.EXAM_ONLY), bands_of=lambda year: bands(f'{year}-wet'))
    print(*marks.items(), sep='\n')

    @functools.lru_cache(maxsize=None)
    def level(name):
        b = bands(name)
        out = rules.levels(detector.built(b, cells.where, weights), b)
        out[~cells.where] = 0
        return out
    return level


def main(strict=False):
    import json
    from .publish import _back
    cells, saved = state.Cells.load(), np.load(state.STATE / 'land.npz')
    built_last = _back(cells, np.unpackbits(saved['last'])[:int(cells.where.sum())].astype(bool))
    level = learned_from_2017(cells) if strict else None
    rows = [replay(cells, y, built_last, level) for y in YEARS]
    total = {k: round(sum(r[k] for r in rows), 1) for k in ('alarms', 'came_true', 'ha', 'ha_true')}
    if strict:
        return print(rows, total)
    out = {'years': rows, 'total': total, 'land_map': int(saved['years'][-1]),
           'detector': json.loads(detector.WEIGHTS.read_text())['test_at_70_percent']}
    state.write(state.WEB / 'proof.json', out)
    print(rows, total)


if __name__ == '__main__':
    main('--strict' in sys.argv)
