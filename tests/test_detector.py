"""The detector on two real cuttings of the wet season 2023: streets of T. Nagar and open Chembarambakkam Lake."""
from pathlib import Path

import numpy as np

from engine import detector

REAL = np.load(Path(__file__).with_name('two_places.npz'))
ALL = np.ones(REAL['streets'].shape[1:], bool)


def test_streets_look_built():
    assert (detector.built(REAL['streets'], ALL) >= 70).mean() > .85


def test_open_lake_does_not():
    assert (detector.built(REAL['lake'], ALL) >= 70).mean() < .01


def test_no_photo_is_said_so():
    bands = REAL['lake'].copy()
    bands[:, :3, :3] = 0
    out = detector.built(bands, ALL)
    assert (out[:3, :3] == 255).all() and out[10, 10] <= 100


def test_cells_outside_the_mask_stay_empty():
    mask = np.zeros_like(ALL)
    mask[5:9, 5:9] = True
    assert np.count_nonzero(detector.built(REAL['streets'], mask)) <= 16
