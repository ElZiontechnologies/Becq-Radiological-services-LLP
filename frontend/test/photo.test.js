// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, photoUrl } from '../js/widgets/photo.js';

test('a large photo is shrunk to 1200 on its long side, keeping its shape', () => {
  assert.deepEqual(fitSize(4000, 3000), { width: 1200, height: 900 });
  assert.deepEqual(fitSize(3000, 4000), { width: 900, height: 1200 });
});

test('a small photo is never enlarged', () => {
  assert.deepEqual(fitSize(640, 480), { width: 640, height: 480 });
});

test('a very thin photo keeps at least one pixel', () => {
  assert.deepEqual(fitSize(10000, 2), { width: 1200, height: 1 });
});

test('the photo address carries its version', () => {
  assert.equal(photoUrl(7, 1733150000123), '/api/clients/7/image?v=1733150000123');
});
