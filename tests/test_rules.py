"""The decisions: what counts as lost, what raises an alarm, what we call a lake."""
import numpy as np
import pytest

from engine import rules, update
from engine.rules import HARD, SOFT, UNSURE, WATER


def field(level, size=8):
    return np.full((size, size), level, np.uint8)


def test_lost_needs_two_seasons_before_and_two_after():
    alive, hard = field(SOFT), field(HARD)
    assert rules.lost(alive, field(WATER), hard, hard).all()
    assert not rules.lost(alive, alive, hard, alive).any()      # one bad season is not a loss
    assert not rules.lost(hard, alive, hard, hard).any()        # already hard in 2017: not our finding
    assert not rules.lost(alive, field(UNSURE), hard, hard).any()


def test_alarm_needs_two_sets_of_photos_in_a_row():
    lake = np.ones((8, 8), int)
    calm = (field(SOFT),) * 4
    assert rules.fresh(*calm, field(HARD), field(HARD), lake).all()
    assert not rules.fresh(*calm, field(SOFT), field(HARD), lake).any()
    assert not rules.fresh(*calm, field(HARD), field(SOFT), lake).any()


def test_a_lake_that_is_only_dry_raises_no_alarm():
    """Open water in every past season and almost no water today: the bed is dry, nobody filled it."""
    lake, was = np.ones((8, 8), int), (field(WATER),) * 4
    assert not rules.fresh(*was, field(HARD), field(HARD), lake).any()


def test_small_specks_are_ignored():
    mask = np.zeros((40, 40), bool)
    mask[2:4, 2:4] = True                                       # 4 cells
    mask[10:20, 10:20] = True                                   # 100 cells = 1 ha
    label, keep = rules.patches(mask, rules.SMALLEST_ALARM)
    assert len(keep) == 1 and (label == keep[0]).sum() == 100


@pytest.mark.parametrize('hectares, built, lost, new, expected', [
    (.4, .4, 0, 0, 'small'), (10, 6, 2, 0, 'missing'), (10, 1, .5, 0, 'shrinking'), (10, 1, 0, .2, 'shrinking'),
    (10, 3, 0, 0, 'partly'), (10, 1, .1, 0, 'here'), (1000, 60, 2, 0, 'here')])
def test_status(hectares, built, lost, new, expected):
    assert rules.status(hectares, built, lost, new) == expected


def totals(**change):
    return {'totals': {'places': 931, 'new_places': 40, 'lost_ha': 77.5, **change}}


def test_guard_lets_an_ordinary_day_through():
    update.guard(None, totals())
    update.guard(totals(), totals(new_places=52, lost_ha=80))


@pytest.mark.parametrize('jump', [{'places': 900}, {'new_places': 300}, {'lost_ha': 200}, {'lost_ha': 0}])
def test_guard_stops_a_strange_day(jump):
    with pytest.raises(update.Suspicious):
        update.guard(totals(), totals(**jump))
