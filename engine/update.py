"""The job that keeps the site alive. Runs every day by itself: python -m engine.update

No new satellite pass: it only notes that it looked. New pass: water levels, the season's picture, the
alarms and (if the sky was clear) the newest photo are refreshed. If anything fails, or the result jumps in a
way real lakes do not, the job stops with an error and yesterday's site stays up.
"""
import datetime as dt
import shutil
import sys

import numpy as np

from . import build, photos, pictures, publish, state, water

CLEAR_ENOUGH = .10                             # cloud share for a photo worth showing
ENOUGH_PHOTOS = 2                              # clear passes needed before we judge this season


class Suspicious(Exception):
    """Today's result is too different from yesterday's to publish without a person looking at it."""


def guard(before, after):
    """Lakes do not vanish overnight. A big jump means bad data (haze, a broken file), not a disaster."""
    if not before:
        return
    a, b = before['totals'], after['totals']
    if a['places'] != b['places']:
        raise Suspicious(f'{a["places"]} places became {b["places"]}')
    if b['new_places'] > max(60, 2 * a['new_places']):
        raise Suspicious(f'{b["new_places"]} alarms, yesterday {a["new_places"]}')
    if abs(a['lost_ha'] - b['lost_ha']) > max(10, .25 * a['lost_ha']):
        raise Suspicious(f'{b["lost_ha"]} hectares lost, yesterday {a["lost_ha"]}')


def run(now, refresh=False):
    before = state.read_web('status.json')
    log, seen = state.read('log.json', []), state.read('seen.json', {})
    part = photos.part_of(now.date().isoformat())
    found = photos.passes(part, now.date())
    new = [d for d in found if d not in seen]
    entry = {'at': now.strftime('%Y-%m-%dT%H:%MZ'), 'new': new}
    if new or refresh:
        clouds = {d: photos.cloud_share(found[d]) for d in new}
        seen.update({d: round(c, 2) for d, c in clouds.items()})
        entry['cloud'] = {d: round(100 * c) for d, c in clouds.items()}
        cells, count = state.Cells.load(), len(state.read('lakes.json'))

        levels = water.many({d: found[d] for d in new if clouds[d] <= photos.HAZY}, cells.lake[::2, ::2], count)
        for year in {d[:4] for d in levels}:
            path = f'water/{year}.json'
            state.write(state.STATE / path, {**state.read(path, {}), **{d: v for d, v in levels.items() if d[:4] == year}})

        usable = [d for d in found if seen[d] <= .8]
        if len(usable) >= ENOUGH_PHOTOS and (refresh or any(d in new for d in usable)):
            build.part(part)
            entry['season'] = part

        clear = [d for d in found if seen[d] <= CLEAR_ENOUGH]
        folder = state.ROOT / 'web' / 'photos'
        if clear and not (folder / clear[-1]).exists():
            pictures.save(found[clear[-1]], folder / clear[-1])
            entry['photo'] = clear[-1]
            keep_one_per_year(folder)
        state.write(state.STATE / 'seen.json', seen)
    state.write(state.STATE / 'log.json', (log + [entry])[-400:])
    publish.everything(now)
    guard(before, state.read_web('status.json'))
    print(entry)
    return entry


def keep_one_per_year(folder):
    """Every finished year keeps one early-year photo; the current season keeps its newest one."""
    early = {p.name[:4]: p.name for p in sorted(folder.glob('20??-0[1-4]-*'), reverse=True)}
    newest = max(p.name for p in folder.glob('20*'))
    for p in folder.glob('20*'):
        if p.name not in early.values() and p.name != newest:
            shutil.rmtree(p)


if __name__ == '__main__':
    run(dt.datetime.now(dt.timezone.utc), refresh='--refresh' in sys.argv)
