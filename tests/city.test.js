/* The page's own reader of the 3D city, and the lights on the roads. */
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const DATA = path.join(__dirname, '../web/data'), bytes = f => { const b = fs.readFileSync(path.join(DATA, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const builder = import('../web/builder.js'), lights = import('../web/lights.js');

/* 'ERI1' by hand: a square house and an L-shaped shed inside lake 88 (the format is written down in engine/city.py). */
function square() {
  const rings = [[[10, 10], [30, 10], [30, 30], [10, 30]], [[100, 100], [100, 160], [120, 160], [120, 120], [160, 120], [160, 100]]], b = [];
  const u32 = n => b.push(n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255), i16 = n => b.push(n & 255, n >> 8 & 255);
  b.push(...Buffer.from('ERI1')); u32(2); u32(1);
  rings.forEach(r => r[0].forEach(i16)); i16(1); i16(88);
  b.push(4, 6, 17, 21, 12, 9);
  for (const r of rings) for (let i = 1; i < r.length; i++) b.push((r[i][0] - r[i - 1][0]) & 255, (r[i][1] - r[i - 1][1]) & 255);
  return { rings, buffer: Uint8Array.from(b).buffer };
}
const area = r => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2;

test('a square of buildings becomes walls and roofs', async () => {
  const { build } = await builder, { rings, buffer } = square(), made = build(buffer), wall = new Int16Array(made.walls), info = new Uint8Array(made.walls), roof = new Int16Array(made.roofs);
  assert.equal(made.buildings, 2);
  assert.equal(made.corners, 10);
  assert.equal(made.walls.byteLength, 120);
  // each building's walls close, and all of them run the same way round
  for (const [from, to, ring] of [[0, 4, rings[0]], [4, 10, rings[1]]]) {
    let turn = 0, x = 0, y = 0;
    for (let k = from; k < to; k++) { const [a, b, c, d] = wall.slice(6 * k, 6 * k + 4); turn += a * d - c * b; x += c - a; y += d - b; }
    assert.deepEqual([x, y], [0, 0]);
    assert.equal(turn / 2, Math.abs(area(ring)));
  }
  assert.deepEqual([...info.slice(8, 11)], [17, 12, 0]);                       // year, height, not in a lake
  assert.deepEqual([...info.slice(12 * 4 + 8, 12 * 4 + 11)], [21, 9, 1]);     // the shed stands in one
  // the roof's triangles cover exactly the shape
  let sum = 0;
  for (let i = 0; i < made.order.length; i += 3) sum += Math.abs(area([0, 1, 2].map(k => { const at = made.order[i + k]; return [roof[4 * at], roof[4 * at + 1]]; })));
  assert.equal(sum, rings.reduce((s, r) => s + Math.abs(area(r)), 0));
});

test('a file that is not a square of buildings is refused', async () => {
  const { build } = await builder;
  assert.throws(() => build(new ArrayBuffer(64)), /not a square/);
});

test('a real square: every roof is closed and every year is known', async () => {
  const { build, unpack } = await builder, buffer = bytes('city/11842-7596.bin'), raw = unpack(buffer), made = build(buffer);
  assert.ok(raw.n > 1000);
  assert.ok(raw.year.every(y => y >= 17 && y <= 23));
  assert.ok(made.order.every(i => i < made.corners));
  assert.ok(made.order.length >= 3 * raw.n);
});

test('the lights keep to the main roads and stay on the map', async () => {
  const { stretches } = await lights, data = stretches(JSON.parse(fs.readFileSync(path.join(DATA, 'roads.json'))));
  assert.equal(data.length % 12, 0);
  assert.ok(data.length / 12 > 800 && data.length / 12 < 4000, `${data.length / 12} lights`);
  assert.ok(data.every(Number.isFinite));
});
