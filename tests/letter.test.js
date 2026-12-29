/* The letter that asks the government to look at fresh hard ground. */
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
globalThis.WORDS = require('../web/words.js');
const parts = Promise.all([import('../web/letter.js'), import('../web/ui.js')]);
const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data', f))), SITE = 'https://example.org/eri/';
const BLAME = /illegal|encroach|occup|criminal|mafia|steal|stole|ஆக்கிரமி|சட்டவிரோத|திருட|குற்றவாளி/i;
const spot = (no, ha) => ({ no, ha, lat: 12.86476, lon: 80.1 + no / 1000, photo: ['2026-02-08', '2026-11-20'] });

test('a lake with seven fresh spots: the five largest, a link to the rest, and how often we are wrong', async () => {
  const [{ letter }] = await parts, words = letter({ id: 9, en: 'Test Lake', kind: 'lake', near: 'Testpur' }, [1, 7, 3, 5, 2, 6, 4].map(n => spot(n, n / 10)), { alarms: 37, came_true: 26 }, SITE);
  assert.match(words, /^Please check new hard ground inside Test Lake, in the Chennai area\.\n/);
  assert.deepEqual([...words.matchAll(/([\d.]+) hectares at/g)].map(m => +m[1]), [.7, .6, .5, .4, .3]);
  assert.match(words, /0\.7 hectares at 12\.86476, 80\.107\nPhotos of 8 Feb 2026 and 20 Nov 2026: https:\/\/example\.org\/eri\/#spot-7-1286476-8010700\nMap: https:\/\/www\.google\.com\/maps\?q=12\.86476,80\.107\n/);
  assert.match(words, /\n2 more: https:\/\/example\.org\/eri\/#lake-9\n/);
  assert.match(words, /26 of 37 such alarms/);
  assert.match(words, /\n\nName:\nPhone:$/);
});

test('every lake with fresh spots gets a letter in both languages: nothing left blank, nobody blamed, short enough to paste', async () => {
  const [{ letter }, { tongue }] = await parts, spots = read('spots.json').features.map(f => f.properties), { total } = read('proof.json');
  for (const code of ['en', 'ta']) {
    tongue.code = code;
    for (const l of read('lakes.json')) {
      const here = spots.filter(p => p.lake === l.id).map(p => ({ ...p, kind: 'new' }));      // older spots stand in, so that this also runs in a season without fresh ones
      if (!here.length) continue;
      const words = letter(l, here, total, SITE);
      assert.doesNotMatch(words, /undefined|NaN|null|{|}/, `${code} ${l.id}`);
      assert.doesNotMatch(words, BLAME, `${code} ${l.id}`);
      assert.ok(words.length < 2000, `${code} ${l.id}: ${words.length} letters`);
      if (code === 'ta') assert.doesNotMatch(words, /\b(the|please|hectares|name)\b/i, `${l.id}`);
    }
  }
  tongue.code = 'en';
});
