"""Our own detector: does this 10 m cell look like buildings or filled ground, or like lake and marsh?

It reads four Sentinel-2 colour bands (the middle value of several clear photos) and looks at colour
and at roughness: houses and rubble are rough at 10 m, a dry lake bed is smooth. The model is a small
logistic regression kept as plain numbers in detector.json, so it runs anywhere NumPy runs.
"""
import json
from pathlib import Path

import numpy as np
from scipy.ndimage import uniform_filter

BANDS = ('B03', 'B04', 'B08', 'B11')          # green, red, near infrared, short-wave infrared
STRIP = 760                                    # rows worked on at a time, to keep memory small (an even number)
WEIGHTS = Path(__file__).with_name('detector.json')


def features(bands):
    """bands: (4, rows, cols) reflectance x 10000 -> (rows, cols, 11)."""
    g, r, n, s = np.asarray(bands, np.float32) / 1e4
    ratio = lambda a, b: (a - b) / (a + b + 1e-4)
    mean = lambda a: uniform_filter(a, 5)
    rough = lambda a: np.sqrt(np.maximum(mean(a * a) - mean(a) ** 2, 0))
    green, water, dry, bright = ratio(n, r), ratio(g, s), ratio(s, n), (g + r + n) / 3
    return np.stack([green, water, dry, bright, s, r - g, rough(bright), rough(green),
                     mean(green), mean(bright), mean(water)], -1)


def squares(x):
    """Every feature, plus every product of two of them."""
    i, j = np.triu_indices(x.shape[-1])
    return np.concatenate([x, x[..., i] * x[..., j]], -1)


def load(path=WEIGHTS):
    return {k: np.array(v, np.float32) for k, v in json.loads(Path(path).read_text())['weights'].items()}


def score(x, w):
    """Features (n, 11) -> chance 0-1 that the cell is built on or filled."""
    z = squares((x - w['mean1']) / w['std1'])
    z = (z - w['mean2']) / w['std2']
    return 1 / (1 + np.exp(-np.clip(z @ w['coef'] + w['intercept'], -30, 30)))


def built(bands, mask, w=None):
    """Percent chance (0-100) for the cells in `mask`; 255 where there was no clear photo."""
    w, bands, out = w or load(), np.asarray(bands), np.zeros(mask.shape, np.uint8)
    for top in range(0, len(mask), STRIP):
        here = mask[top:top + STRIP]
        if not here.any():
            continue
        above = min(top, 2)                    # two extra rows on each side, because roughness looks at 5 x 5 cells
        x = features(bands[:, top - above:top + STRIP + 2])[above:above + len(here)][here]
        p = np.concatenate([score(x[a:a + 200_000], w) for a in range(0, len(x), 200_000)])
        p = np.round(p * 100).astype(np.uint8)
        p[bands[:, top:top + STRIP][:, here].min(0) == 0] = 255
        out[top:top + STRIP][here] = p
    return out
