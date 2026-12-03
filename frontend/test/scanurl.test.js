// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanUrl } from '../js/scanurl.js';

test('a QR link uses the public address', () => {
  assert.equal(scanUrl('https://qa.becq.in', 'equipment-register', 12), 'https://qa.becq.in/#equipment-register/12/scan');
});

test('a trailing slash does not give //#', () => {
  assert.equal(scanUrl('https://qa.becq.in/', 'client-dashboard', 3), 'https://qa.becq.in/#client-dashboard/3/scan');
});

test('without a public address the link uses the page address', () => {
  assert.equal(scanUrl('', 'equipment-register', 12, 'http://15.206.80.0'), 'http://15.206.80.0/#equipment-register/12/scan');
});
