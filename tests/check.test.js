const { test } = require('node:test'), assert = require('node:assert/strict');
const Check = require('../web/check.js');
const square = { type: 'Polygon', coordinates: [[[80.2, 12.9], [80.21, 12.9], [80.21, 12.91], [80.2, 12.91], [80.2, 12.9]], [[80.204, 12.904], [80.206, 12.904], [80.206, 12.906], [80.204, 12.906], [80.204, 12.904]]] };

test('inside, in a hole, and outside', () => {
  assert.equal(Check.metres(12.902, 80.202, square), 0);
  assert.ok(Check.metres(12.905, 80.205, square) > 80);                       // an island in the lake is not lake
  const east = Check.metres(12.905, 80.211, square);                         // 0.001 degrees east of the edge
  assert.ok(Math.abs(east - 108.5) < 1, east);
});

test('several outlines count as one lake', () => {
  const two = { type: 'MultiPolygon', coordinates: [square.coordinates, [[[80.3, 12.9], [80.31, 12.9], [80.31, 12.91], [80.3, 12.9]]]] };
  assert.equal(Check.metres(12.902, 80.309, two), 0);
});

test('old water looks at the nine squares around the spot', () => {
  const frame = { z: 13, left: 0, top: 0, cols: 5, rows: 5 }, pixels = new Uint8ClampedArray(100);
  const [c, r] = Check.cell(12.9, 80.2, frame);
  Object.assign(frame, { left: c - 2, top: r - 2 });
  pixels[4 * (1 * 5 + 1)] = 40;                                               // one square up and left
  assert.equal(Check.waterSeen(12.9, 80.2, frame, pixels), 40);
  pixels[4 * (1 * 5 + 1)] = 0; pixels[0] = 90;                                // two squares away
  assert.equal(Check.waterSeen(12.9, 80.2, frame, pixels), 0);
});

test('the lakes within a kilometre, nearest first', () => {
  const at = (id, lon) => ({ id, box: [lon, 12.9, lon + .001, 12.901] }), box = ([w, s, e, n]) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
  const lakes = [at('far', 80.2105), at('second', 80.205), at('here', 80.2)], found = Check.lakesWithin(12.9005, 80.2005, lakes, id => box(lakes.find(l => l.id === id).box));
  assert.deepEqual(found.map(([, l]) => l.id), ['here', 'second']);                       // the third is 1,085 metres away
  assert.equal(found[0][0], 0);
  assert.ok(Math.abs(found[1][0] - 488) < 3, found[1][0]);
});

test('the answer', () => {
  const at = m => ({ lake: {}, metres: m });
  assert.equal(Check.verdict(0, at(0)), 'inside');
  assert.equal(Check.verdict(30, at(400)), 'water');
  assert.equal(Check.verdict(4, at(400)), 'none');                            // under 5 looks in 100 can be shadow or rain
  assert.equal(Check.verdict(0, at(150)), 'close');
  assert.equal(Check.verdict(0, null), 'none');
});

test('inside two outlines, the smaller lake is named', () => {
  const small = { type: 'Polygon', coordinates: [[[80.201, 12.901], [80.203, 12.901], [80.203, 12.903], [80.201, 12.903], [80.201, 12.901]]] };
  const lakes = [{ id: 1, ha: 100, box: [80.2, 12.9, 80.21, 12.91] }, { id: 2, ha: 4, box: [80.201, 12.901, 80.203, 12.903] }];
  assert.equal(Check.nearestLake(12.902, 80.202, lakes, id => id === 1 ? square : small).lake.id, 2);
  assert.equal(Check.nearestLake(13.2, 80.202, lakes, () => square), null);
});
