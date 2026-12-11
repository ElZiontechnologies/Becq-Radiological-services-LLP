// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, blockOf, pageNumbers, pageWindow } from '../js/pages.js';

const gap = (side, block) => ({ gap: side, block });

test('a short list shows every page and no …', () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(3, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(pageNumbers(8, 8), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('pages come seven at a time, with the first and last page beside them', () => {
  assert.deepEqual(pageNumbers(1, 20), [1, 2, 3, 4, 5, 6, 7, gap('after', 1), 20]);
  assert.deepEqual(pageNumbers(7, 20), [1, 2, 3, 4, 5, 6, 7, gap('after', 1), 20]);
  assert.deepEqual(pageNumbers(8, 20), [1, gap('before', 0), 8, 9, 10, 11, 12, 13, 14, gap('after', 2), 20]);
  assert.deepEqual(pageNumbers(14, 20), [1, gap('before', 0), 8, 9, 10, 11, 12, 13, 14, gap('after', 2), 20]);
  assert.deepEqual(pageNumbers(20, 20), [1, gap('before', 1), 15, 16, 17, 18, 19, 20]);
});

test('… shows another block without changing page', () => {
  assert.deepEqual(pageNumbers(1, 20, 1), [1, gap('before', 0), 8, 9, 10, 11, 12, 13, 14, gap('after', 2), 20]);
  assert.deepEqual(pageNumbers(1, 20, 2), [1, gap('before', 1), 15, 16, 17, 18, 19, 20]);
  assert.deepEqual(pageNumbers(1, 20, 99), pageNumbers(1, 20, 2), 'a block past the end stops at the last one');
  assert.deepEqual(pageNumbers(1, 20, -3), pageNumbers(1, 20, 0));
});

test('a lone last page joins the block before it instead of making its own', () => {
  assert.deepEqual(pageNumbers(15, 15), [1, gap('before', 0), 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(pageNumbers(1, 9), [1, 2, 3, 4, 5, 6, 7, gap('after', 1), 9]);
  assert.deepEqual(pageNumbers(9, 9), [1, gap('before', 0), 8, 9]);
});

test('every page of any list can be reached, and no page shows twice', () => {
  for (let pages = 1; pages <= 60; pages++) {
    const seen = new Set();
    for (let b = 0; b <= blockOf(pages, pages); b++) {
      const nums = pageNumbers(1, pages, b).filter((n) => typeof n === 'number');
      assert.equal(new Set(nums).size, nums.length, `pages ${pages} block ${b}`);
      assert.ok(nums.filter((n) => n !== 1 && n !== pages).length <= BLOCK);
      nums.forEach((n) => seen.add(n));
    }
    assert.equal(seen.size, pages, `pages ${pages}`);
    for (let page = 1; page <= pages; page++) {
      assert.ok(pageNumbers(page, pages).includes(page), `page ${page} of ${pages} is on show`);
    }
  }
});

test('odd input is kept inside the list', () => {
  assert.deepEqual(pageNumbers(0, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(NaN, 0), [1]);
  assert.deepEqual(pageWindow(1, 20), { block: 1, start: 8, end: 14, first: true, last: true, before: 0, after: 2 });
});
