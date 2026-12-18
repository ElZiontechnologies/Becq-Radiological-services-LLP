// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { threeDecimals } from '../js/reports/decimals.js';

test('a reading keeps at most 3 decimals', () => {
  assert.equal(threeDecimals('1.2345'), '1.234');
  assert.equal(threeDecimals('.12345'), '.123');
  assert.equal(threeDecimals('1,500.12345'), '1,500.123');
});

test('a pasted reading is rounded', () => {
  assert.equal(threeDecimals('62.42499', true), '62.425');
});

test('anything shorter, or not a plain number, is left alone', () => {
  for (const x of ['', '1', '1.', '1.234', '70-90', 'Auto', '1.o', '-1.2']) assert.equal(threeDecimals(x), x);
});
