import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MACHINES, machineSvg, pickMachine } from '../js/login-machines.js';

test('the sign-in panel never shows the same machine twice in a row', () => {
  for (let last = 0; last < MACHINES.length; last++) {
    for (let r = 0; r < 1; r += 0.01) {
      const i = pickMachine(MACHINES.length, last, () => r);
      assert.notEqual(i, last);
      assert.ok(i >= 0 && i < MACHINES.length);
    }
  }
});

test('every machine can come up, and a missing or odd last choice allows any', () => {
  const seen = new Set();
  for (let r = 0; r < 1; r += 0.01) seen.add(pickMachine(MACHINES.length, 2, () => r));
  assert.deepEqual([...seen].sort(), [0, 1, 3, 4]);
  for (const last of [NaN, -1, 99, null]) {
    const all = new Set();
    for (let r = 0; r < 1; r += 0.01) all.add(pickMachine(MACHINES.length, last, () => r));
    assert.equal(all.size, MACHINES.length);
  }
  assert.equal(pickMachine(1, 0), 0);
});

test('each machine is a whole drawing with an exposure and a detector', () => {
  MACHINES.forEach(([key], i) => {
    const svg = machineSvg(i);
    assert.match(svg, new RegExp(`^<svg class="lg-xray m-${key}"`));
    assert.match(svg, /<\/svg>$/);
    assert.match(svg, /class="x-beam"/);
    assert.match(svg, /class="x-field"/);
    assert.match(svg, /class="x-det"/);
    assert.match(svg, /class="x-(arm|spin)"/);
  });
});
