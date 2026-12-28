"""The daily job without the internet, the grid, alarm numbers and the feed."""
import datetime as dt
import json
import shutil
import xml.etree.ElementTree as xml

import numpy as np
import pytest

from engine import area, photos, publish, state, update, water

NOW = dt.datetime(2026, 12, 27, 15, 37, tzinfo=dt.timezone.utc)


def test_grid_goes_there_and_back():
    row, col = area.cell_of(80.2341, 13.0418)
    lon, lat = area.to_degrees(area.X0 + (col + .5) * area.CELL, area.Y1 - (row + .5) * area.CELL)
    assert abs(lon - 80.2341) < 1e-4 and abs(lat - 13.0418) < 1e-4
    assert area.cell_of(81.0, 13.0) is None


def test_parts_of_the_year():
    assert [photos.part_of(d) for d in ('2026-12-25', '2027-02-01', '2027-05-01', '2027-08-01')] == ['2026-wet', '2026-wet', '2027-dry', '2027-mid']
    assert photos.months_of('2026-wet') == [(2026, 11), (2026, 12), (2027, 1), (2027, 2), (2027, 3)]


def test_usual_needs_four_years():
    series = {f'{y}-11': v for y, v in zip(range(2020, 2026), (10, 20, 30, 40, 50, 60))}
    assert water.usual(series, '2026-11-20') == 35
    assert water.usual({'2025-11': 10, '2024-11': 20}, '2026-11-20') is None


def spot(lat, lon, **more):
    return {'type': 'Feature', 'properties': {'lat': lat, 'lon': lon, 'lake': 1, 'ha': 1.0, **more}}


def test_an_alarm_keeps_its_number():
    first = publish.keep_ids([spot(12.9, 80.2), spot(13.0, 80.1)], [], '2026-12-01')
    assert [f['properties']['no'] for f in first] == [1, 2]
    second = publish.keep_ids([spot(13.0004, 80.1003), spot(13.1, 80.1)], first, '2026-12-15')
    assert [(f['properties']['no'], f['properties']['since']) for f in second] == [(2, '2026-12-01'), (3, '2026-12-15')]


def test_feed_is_valid_and_newest_first():
    made = publish.keep_ids([spot(12.9, 80.2)], [], '2026-12-01') + [spot(13.0, 80.1, no=2, since='2026-12-15')]
    root = xml.fromstring(publish.feed('https://x.example/', made, {1: 'A & B <Lake>'}, '2026-12-16T00:00:00Z').split('\n', 1)[1])
    ns = {'a': 'http://www.w3.org/2005/Atom'}
    titles = [t.text for t in root.findall('a:entry/a:title', ns)]
    assert len(titles) == 2 and titles[0].startswith('A & B <Lake>') and root.find('a:entry/a:link', ns).get('href').endswith('#spot-2')


@pytest.fixture
def copy(tmp_path, monkeypatch):
    """A private copy of state/ and web/ (photos as empty folders), so the real files are never touched."""
    real = state.ROOT
    shutil.copytree(real / 'state', tmp_path / 'state')
    shutil.copytree(real / 'web' / 'data', tmp_path / 'web' / 'data', ignore=shutil.ignore_patterns('city', 'streets'))
    shutil.copytree(real / 'web' / 'photos' / 'spots', tmp_path / 'web' / 'photos' / 'spots')
    for day in (real / 'web' / 'photos').glob('20*'):
        (tmp_path / 'web' / 'photos' / day.name).mkdir()
    monkeypatch.setattr(state, 'ROOT', tmp_path)
    monkeypatch.setattr(state, 'STATE', tmp_path / 'state')
    monkeypatch.setattr(state, 'WEB', tmp_path / 'web' / 'data')
    return tmp_path


def test_a_day_without_a_new_pass_only_notes_that_it_looked(copy, monkeypatch):
    seen = state.read('seen.json')
    monkeypatch.setattr(photos, 'passes', lambda part, today: dict.fromkeys(seen))
    before = json.loads((copy / 'web/data/lakes.json').read_text())
    entry = update.run(NOW)
    status = json.loads((copy / 'web/data/status.json').read_text())
    assert entry['new'] == [] and status['log'][0]['at'] == '2026-12-27T15:37Z' and status['checked'].startswith('2026-12-27')
    assert json.loads((copy / 'web/data/lakes.json').read_text()) == before


def test_no_internet_changes_nothing(copy, monkeypatch):
    def broken(part, today):
        raise ConnectionError('no route')
    monkeypatch.setattr(photos, 'passes', broken)
    before = {p: p.read_bytes() for p in copy.rglob('*.json')}
    with pytest.raises(ConnectionError):
        update.run(NOW)
    assert all(p.read_bytes() == b for p, b in before.items())


def test_a_cloudy_pass_is_noted_and_not_used(copy, monkeypatch):
    seen = state.read('seen.json')
    monkeypatch.setattr(photos, 'passes', lambda part, today: {**dict.fromkeys(seen), '2026-12-27': None})
    monkeypatch.setattr(photos, 'cloud_share', lambda folders: .97)
    entry = update.run(NOW)
    assert entry['cloud'] == {'2026-12-27': 97} and 'season' not in entry and 'photo' not in entry
    assert '2026-12-27' not in state.read('water/2026.json')


def test_one_photo_a_year_is_kept(tmp_path):
    for d in ('2025-02-13', '2026-02-08', '2026-11-20', '2026-12-27'):
        (tmp_path / d).mkdir()
    update.keep_one_per_year(tmp_path)
    assert sorted(p.name for p in tmp_path.iterdir()) == ['2025-02-13', '2026-02-08', '2026-12-27']


def test_published_files_fit_together():
    """The real files in web/: every spot has its lake, its picture and a place on the map."""
    lakes, found, status = (state.read_web(n) for n in ('lakes.json', 'spots.json', 'status.json'))
    ids = {f['id'] for f in lakes}
    assert {f['id'] for f in state.read_web('outlines.json')['features']} == ids and len(ids) == status['totals']['places']
    for f in found['features']:
        p = f['properties']
        assert p['lake'] in ids and area.cell_of(p['lon'], p['lat']) and 0 <= p['witness'] <= 100
        assert (state.ROOT / 'web/photos/spots' / f'{p["no"]}-{p["photo"][0]}-{p["photo"][1]}.webp').exists()
    assert all((state.ROOT / 'web/photos' / d / '12').is_dir() for d in status['photos'])
    assert np.isclose(sum(f['lost'] for f in lakes), status['totals']['lost_ha'], atol=.6)
