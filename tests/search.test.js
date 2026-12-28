const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const Search = require('../web/search.js');
const data = n => JSON.parse(fs.readFileSync(path.join(__dirname, '../web/data', n)));
const index = Search.index([
  ...data('lakes.json').map(l => ({ name: l.en || l.kind, ta: l.ta, kind: 'lake', near: `${l.near} ${l.near_ta}`, size: l.ha, lake: l })),
  ...data('search.json').map(([name, ta, kind, lat, lon, near]) => ({ name, ta, kind, lat, lon, near }))]);
const names = (text, n = 3) => Search.find(index, text).slice(0, n).map(e => e.lake ? e.lake.en : e.name);

for (const [typed, wanted] of [
  ['pallikaranai marsh', 'Pallikaranai Marsh'], ['pallikarnai', 'Pallikaranai Marsh'], ['chembarambakam eri', 'Chembarambakkam Lake'], ['korattoor', 'Korattur Lake'],
  ['velacheri', 'Velachery Lake'], ['Velachery', 'Velachery'], ['வேளச்சேரி', 'Velachery'], ['புழல்', 'Puzhal Lake'], ['T nagar', 'Thiyagaraya Nagar'], ['anna nagr', 'Anna Nagar'], ['solinganalur', 'Sholinganallur'],
  ['madipakam', 'Madipakkam Lake'], ['sathyabama', 'Sathyabama university'], ['omr', 'Rajiv Gandhi Salai']])
  test(`"${typed}" finds ${wanted}`, () => assert.ok(names(typed).includes(wanted), names(typed).join(', ')));

test('street + area gives the street inside that area', () => {
  const area = index.find(i => i.e.kind === 'area' && i.e.name === 'Perungudi').e, [first] = Search.find(index, 'gandhi street perungudi');
  assert.equal(first.kind, 'street');
  assert.match(first.name, /Gandhi/);
  assert.ok(Math.hypot(first.lat - area.lat, first.lon - area.lon) * 110 < 4);
});

test('a name typed exactly comes first', () => {
  assert.deepEqual(names('Velachery', 1), ['Velachery']);
  assert.deepEqual(names('Kannagi Nagar', 1), ['Kannagi Nagar']);
  assert.deepEqual(names('anna salai', 1), ['Anna Salai']);
});

test('half a word finds names that start with it, before names that only sound like it', () => {
  for (const [typed, starts] of [['ve', /^ve/i], ['mad', /^mad/i], ['tam', /^th?am/i], ['ad', /^ad/i], ['kann', /^kann/i]]) for (const n of names(typed, 5)) assert.match(n, starts, `${typed}: ${names(typed, 5).join(', ')}`);
  assert.ok(names('ma', 8).every(Boolean), 'marshes without a name stay out of the way');
  assert.ok(names('velac', 5).includes('Velachery'), names('velac', 5).join(', '));
});

test('a lake without a name is found by its label', () => {
  const [marsh] = Search.find(index, 'marsh near karanai'), pond = Search.find(index, 'pond near kannagi nagar').slice(0, 4);
  assert.deepEqual([marsh.lake.kind, marsh.lake.near], ['marsh', 'Karanai']);
  assert.ok(pond.some(e => e.lake && e.lake.kind === 'pond' && e.lake.near === 'Kannagi Nagar'));
});

test('nonsense finds nothing, empty finds nothing', () => {
  assert.deepEqual(Search.find(index, 'qqxxqqvvbb'), []);
  assert.deepEqual(Search.find(index, '  .,! '), []);
});

test('coordinates and map links', () => {
  assert.deepEqual(Search.point('12.9345, 80.2123'), [12.9345, 80.2123]);
  assert.deepEqual(Search.point('https://www.google.com/maps/place/X/@12.9345,80.2123,17z/data=!3m1'), [12.9345, 80.2123]);
  assert.deepEqual(Search.point('https://maps.google.com/?q=12.9345%2C80.2123'), [12.9345, 80.2123]);
  assert.equal(Search.point('12 cross street, 2nd avenue'), null);
  assert.equal(Search.point('100% real %zz'), null);
});

test('a search takes well under a tenth of a second', () => {
  const t = performance.now();
  for (const q of ['velachery', 'gandhi street perungudi', 'sathyabama', 'qqxxqq']) Search.find(index, q);
  assert.ok((performance.now() - t) / 4 < 100);
});
