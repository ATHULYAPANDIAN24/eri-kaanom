"""Trains the detector again from scratch (needs scikit-learn; about five minutes, most of it downloading photos).

    python -m engine.train            train, test and print; nothing is saved
    python -m engine.train --save     also replace detector.json (then rebuild every part with engine.build)

Nobody drew the answers by hand. A cell counts as built where two maps made by others agree: the yearly land map
(this year and the next) and Google's Open Buildings. It counts as open where both see nothing. A quarter of the
city, in blocks of 2.5 km, and the whole 2021 season are never trained on: they are the exam.
"""
import json
import sys

import numpy as np
from scipy.ndimage import maximum_filter

from . import area, buildings, detector, history, photos, state

SEASONS, EXAM_ONLY = (2017, 2021, 2023), 2021
BLOCK_ROWS, BLOCK_COLS = 266, 250


def answers(year):
    """(built, open) masks for the wet season that starts in `year`."""
    this, following = history.built(year), history.built(year + 1)
    presence = 100 * buildings.year(min(max(year, 2018), 2023))[1]
    return this & following & (presence >= 25), ~this & ~following & (presence < 3) & (maximum_filter(presence, 3) < 15)


def exam_blocks(rng):
    block = (np.arange(area.ROWS) // BLOCK_ROWS)[:, None] * 100 + (np.arange(area.COLS) // BLOCK_COLS)[None, :]
    every = np.unique(block)
    return np.isin(block, rng.permutation(every)[:len(every) // 4])


def train(seasons=SEASONS, bands_of=None):
    from sklearn.linear_model import LogisticRegression
    rng, lake = np.random.default_rng(1), state.Cells.load().where
    exam, xs, ys, papers = exam_blocks(rng), [], [], {}

    def pick(mask, n):
        i = np.flatnonzero(mask)
        return rng.choice(i, min(n, len(i)), replace=False)

    for year in seasons:
        if bands_of:
            bands = bands_of(year)
        else:
            found = photos.passes(f'{year}-wet')
            bands = photos.join(found, list(photos.clearest(found)))
        clear, x = bands.min(0) > 0, detector.features(bands).reshape(-1, 11)
        built, open_land = (m & clear for m in answers(year))
        if year != EXAM_ONLY:
            rows = np.concatenate([pick(built & ~exam, 30_000), pick(built & ~exam & lake, 6_000),
                                   pick(open_land & ~exam, 25_000), pick(open_land & ~exam & lake, 30_000)])
            xs.append(x[rows])
            ys.append(built.ravel()[rows])
        for name, where in (('unseen blocks', exam), ('unseen blocks inside lakes', exam & lake)):
            papers[f'{year}, {name}'] = x[pick(built & where, 40_000)], x[pick(open_land & where, 40_000)]

    x, y = np.concatenate(xs), np.concatenate(ys)
    w = {'mean1': x.mean(0), 'std1': x.std(0)}
    q = detector.squares((x - w['mean1']) / w['std1'])
    w |= {'mean2': q.mean(0), 'std2': q.std(0)}
    model = LogisticRegression(max_iter=500, alpha=1 / .3).fit((q - w['mean2']) / w['std2'], y)
    w |= {'coef': model.coef_[0], 'intercept': model.intercept_[0]}
    marks = {}
    for name, (yes, no) in papers.items():
        a, b = detector.score(yes, w), detector.score(no, w)
        marks[name] = {'built cells found': round(float((a >= .7).mean()), 3),
                       'lake or open land wrongly called built': round(float((b >= .7).mean()), 4), 'cells tested': [len(a), len(b)]}
    return w, marks


if __name__ == '__main__':
    weights, marks = train()
    for line in marks.items():
        print(*line)
    if '--save' in sys.argv:
        old = json.loads(detector.WEIGHTS.read_text())
        old |= {'test_at_70_percent': marks, 'weights': {k: np.round(np.asarray(v, float), 6).tolist() for k, v in weights.items()}}
        detector.WEIGHTS.write_text(json.dumps(old, indent=1))
