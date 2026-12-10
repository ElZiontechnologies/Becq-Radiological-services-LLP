// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, matchOptions } from '../js/option-match.js';

const opts = ['All modalities', 'Computed tomography (CT)', 'C-Arm', 'Mammography', 'Mobile / portable radiography',
  'Fixed radiography', 'Dental (OPG)', 'Interventional radiology (Cath lab)', 'BMD (DEXA)']
  .map((text, index) => ({ index, text }));
const texts = (q) => matchOptions(opts, q).map((o) => o.text);

test('nothing typed: every option, in order', () => {
  assert.deepEqual(texts(''), opts.map((o) => o.text));
  assert.deepEqual(texts('   '), opts.map((o) => o.text));
});

test('starts-with first, then a word that starts with it, then anywhere', () => {
  assert.deepEqual(texts('m'), ['Mammography', 'Mobile / portable radiography', 'All modalities',
    'Computed tomography (CT)', 'C-Arm', 'BMD (DEXA)']);
  assert.deepEqual(texts('radio'), ['Mobile / portable radiography', 'Fixed radiography', 'Interventional radiology (Cath lab)']);
});

test('every word must match, in any order, any case', () => {
  assert.deepEqual(texts('radiography fixed'), ['Fixed radiography']);
  assert.deepEqual(texts('CT'), ['Computed tomography (CT)']);
  assert.deepEqual(texts('xyz'), []);
});

test('the index of each option is kept, so the right one is picked', () => {
  assert.equal(matchOptions(opts, 'dexa')[0].index, 8);
});

test('fold ignores case, accents and extra spaces', () => {
  assert.equal(fold('  Ré  Sumé '), 're sume');
  assert.equal(fold(null), '');
});
