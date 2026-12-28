"""The rules that turn yearly pictures into plain facts. Small, pure functions: see tests/test_rules.py.

A level is what one 10 m cell looked like in one part of the year.
"""
import numpy as np
from scipy import ndimage

SOFT, UNSURE, HARD, UNSEEN, WATER = 0, 1, 2, 3, 4   # plants or mud / can't tell / built or filled / cloud / open water
SMALLEST_LOSS, SMALLEST_ALARM = 15, 20              # cells: 0.15 ha and 0.2 ha
ONLY_DRY = .95                                      # an alarm on former open water waits if the lake holds less than this


def levels(chance, bands):
    """Detector percent (255 = no photo) and colour bands -> levels."""
    green, swir = bands[0].astype(np.float32), bands[3].astype(np.float32)
    wet = (green - swir) / (green + swir + 1) > .05
    out = np.full(chance.shape, UNSURE, np.uint8)
    out[chance < 40] = SOFT
    out[(chance < 40) & wet] = WATER
    out[(chance >= 70) & (chance <= 100)] = HARD
    out[chance == 255] = UNSEEN
    return out


def alive(level):
    return (level == SOFT) | (level == WATER)


def lost(first, second, before_last, last):
    """Lake or marsh in both 2017 and 2018, hard ground in both of the last two wet seasons."""
    return alive(first) & alive(second) & (before_last == HARD) & (last == HARD)


def fresh(first, second, before_last, last, mid, now, lake):
    """New alarm: hard in two photo sets in a row, and alive in every wet season we compare with.

    A lake that is only dry can look hard. So where there was open water last season, the alarm waits
    until the lake as a whole holds about as much water as it did then.
    """
    n = int(lake.max()) + 1
    held = np.bincount(lake[last == WATER], minlength=n).astype(float)
    holds = np.bincount(lake[now == WATER], minlength=n)
    only_dry = (last == WATER) & (holds < ONLY_DRY * held)[lake]
    return (alive(first) & alive(second) & alive(before_last) & alive(last)
            & (mid == HARD) & (now == HARD) & ~only_dry)


def patches(mask, least):
    """Touching cells joined into places of at least `least` cells: (label grid, [labels], biggest first)."""
    label, _ = ndimage.label(mask, np.ones((3, 3)))
    size = np.bincount(label.ravel())
    size[0] = 0
    keep = [int(i) for i in np.argsort(-size) if size[i] >= least]
    return label, keep


def built_on(before_last, last, land_map):
    """At least two of three witnesses say buildings: our last two wet seasons, and the yearly land map."""
    return (before_last == HARD).astype(np.int8) + (last == HARD) + land_map >= 2


def status(hectares, built_ha, lost_ha, new_ha):
    """small: under half a hectare, too small to judge from space. missing: half or more is hard ground.
    shrinking: part of it turned into hard ground since 2018. partly: a fifth or more is hard ground, mostly from
    before 2018. here: no loss that we can see."""
    if hectares < .5:
        return 'small'
    if built_ha >= .5 * hectares:
        return 'missing'
    if lost_ha + new_ha >= max(.15, .003 * hectares):
        return 'shrinking'
    return 'partly' if built_ha >= .2 * hectares else 'here'
