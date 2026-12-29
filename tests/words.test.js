const { test } = require('node:test'), assert = require('node:assert/strict');
const WORDS = require('../web/words.js');
const flat = (o, at = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'object' ? flat(v, `${at}${k}.`) : [[at + k, v]]);
const holes = text => (text.match(/{\w+}/g) || []).sort().join();

test('every sentence exists in both languages with the same blanks', () => {
  const en = new Map(flat(WORDS.en)), ta = new Map(flat(WORDS.ta));
  assert.deepEqual([...en.keys()].sort(), [...ta.keys()].sort());
  for (const [k, v] of en) assert.equal(holes(ta.get(k)), holes(v), k);
});

test('Tamil sentences are in Tamil', () => {
  for (const [k, v] of flat(WORDS.ta)) if (k !== 'other' && !k.startsWith('foot')) assert.match(v, /[\u0b80-\u0bff]|^\d|^{/, k);
});

test('we never blame anyone or promise a legal answer', () => {
  for (const [k, v] of flat(WORDS.en)) assert.doesNotMatch(v, /illegal|encroach|guarantee|\bsafe\b|criminal|mafia/i, k);
  for (const [k, v] of flat(WORDS.ta)) assert.doesNotMatch(v, /ஆக்கிரமி|சட்டவிரோத|குற்றவாளி/, k);
});
