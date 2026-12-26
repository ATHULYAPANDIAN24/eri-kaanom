"""The phone (check.js) and the web API (ask.py) must give the same answer. 400 random spots plus the middle of 60 lakes."""
import json
import random
import subprocess
from pathlib import Path

import pytest

from engine import area, ask

HERE = Path(__file__).parent
SCRIPT = r"""
const fs = require('fs'), Check = require('../web/check.js'), zlib = require('zlib');
const data = n => JSON.parse(fs.readFileSync(`../web/data/${n}.json`)), lakes = data('lakes'), frame = data('ground');
const outline = new Map(data('outlines').features.map(f => [f.id, f.geometry])), red = fs.readFileSync(process.argv[2]), rgba = { };
const pixels = new Proxy(rgba, { get: (_, i) => red[i / 4] });
const out = JSON.parse(fs.readFileSync(process.argv[3])).map(([lat, lon]) => {
  const seen = Check.waterSeen(lat, lon, frame, pixels), near = Check.nearestLake(lat, lon, lakes, id => outline.get(id));
  return [Check.verdict(seen, near), seen, near && near.lake.id, near && near.metres];
});
console.log(JSON.stringify(out));
"""


def test_phone_and_api_agree(tmp_path):
    facts, _, red, _ = ask.book()
    w, s, e, n = area.degrees_box()
    dice = random.Random(7)
    spots = [(dice.uniform(s + .01, n - .01), dice.uniform(w + .01, e - .01)) for _ in range(400)] + [(f['lat'], f['lon']) for f in facts[::16]]
    (tmp_path / 'red').write_bytes(red.tobytes())
    (tmp_path / 'spots').write_text(json.dumps(spots))
    phone = json.loads(subprocess.run(['node', '-e', SCRIPT, 'x', tmp_path / 'red', tmp_path / 'spots'], cwd=HERE, check=True, capture_output=True, text=True).stdout)
    kinds = set()
    for (lat, lon), (answer, seen, lake, metres) in zip(spots, phone):
        ours = ask.spot(lat, lon)
        if metres is not None and 0 < metres < 1490 and abs(metres - 150) > 3 and ours['metres'] > 0:
            assert ours['metres'] == pytest.approx(metres, rel=.01, abs=2), (lat, lon)
        if metres is None or metres > 3 and abs(metres - 150) > 3 and metres < 1490 or metres == 0 and ours['metres'] == 0:
            assert (ours['answer'], ours['water_seen']) == (answer, seen), (lat, lon)
        kinds.add(answer)
    assert kinds == {'inside', 'water', 'close', 'none'}


def test_known_places():
    assert ask.spot(13.165, 80.18)['lake']['en'] == 'Puzhal Lake'
    assert ask.spot(12.8658, 80.2121)['answer'] == 'inside'      # marsh near Karanai, now under factories
    assert ask.spot(13.0418, 80.2341)['answer'] == 'none'        # T. Nagar: filled a century ago, satellites cannot know
    assert not ask.covers(13.0, 81.0)
