"""How far can you trust an alarm? Replays the finished seasons 2022 to 2024 with only what was known then,
and asks a source we did not make (the yearly land map) whether each alarm ended up as buildings.

    python -m engine.replay        prints the result and writes web/data/proof.json
"""
import numpy as np

from . import detector, rules, state


def replay(cells, year, built_last):
    level = lambda name: cells.part(name)[0]
    first, second = level('2017-wet'), level('2018-wet')
    alarm = rules.fresh(first, second, level(f'{year - 2}-wet'), level(f'{year - 1}-wet'), level(f'{year}-mid'), level(f'{year}-wet'), cells.lake)
    label, keep = rules.patches(alarm, rules.SMALLEST_ALARM)
    came_true = [bool(built_last[label == i].mean() >= .5) for i in keep]
    size = [float((label == i).sum()) * state.area_ha() for i in keep]
    return {'year': year, 'alarms': len(keep), 'came_true': sum(came_true), 'ha': round(sum(size), 1),
            'ha_true': round(sum(s for s, t in zip(size, came_true) if t), 1)}


def main():
    import json
    from .publish import _back
    cells, saved = state.Cells.load(), np.load(state.STATE / 'land.npz')
    built_last = _back(cells, np.unpackbits(saved['last'])[:int(cells.where.sum())].astype(bool))
    rows = [replay(cells, y, built_last) for y in (2022, 2023, 2024)]
    total = {k: round(sum(r[k] for r in rows), 1) for k in ('alarms', 'came_true', 'ha', 'ha_true')}
    out = {'years': rows, 'total': total, 'land_map': int(saved['years'][-1]),
           'detector': json.loads(detector.WEIGHTS.read_text())['test_at_70_percent']}
    state.write(state.WEB / 'proof.json', out)
    print(rows, total)


if __name__ == '__main__':
    main()
