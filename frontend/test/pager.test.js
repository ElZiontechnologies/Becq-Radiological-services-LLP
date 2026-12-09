// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageNumbers } from '../js/pages.js';

test('a short list shows every page', () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(3, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('a long list keeps the first and last page and skips the rest with …', () => {
  assert.deepEqual(pageNumbers(1, 20), [1, 2, 3, 4, 5, '…', 20]);
  assert.deepEqual(pageNumbers(4, 20), [1, '…', 3, 4, 5, '…', 20]);
  assert.deepEqual(pageNumbers(10, 20), [1, '…', 9, 10, 11, '…', 20]);
  assert.deepEqual(pageNumbers(17, 20), [1, '…', 16, 17, 18, '…', 20]);
  assert.deepEqual(pageNumbers(20, 20), [1, '…', 16, 17, 18, 19, 20]);
});

test('the row is always the same length on a long list, so the arrows stay put', () => {
  for (let page = 1; page <= 50; page++) assert.equal(pageNumbers(page, 50).length, 7);
});
