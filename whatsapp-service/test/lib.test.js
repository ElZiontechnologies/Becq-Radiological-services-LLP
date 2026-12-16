import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timingSafeEqual } from 'node:crypto';
import { chatId, sameToken } from '../lib.js';

test('Indian mobiles get the country code', () => {
  assert.equal(chatId('98430 12345'), '919843012345@c.us');
  assert.equal(chatId('098430-12345'), '919843012345@c.us');
  assert.equal(chatId('+91 98430 12345'), '919843012345@c.us');
});

test('anything that is not a mobile number is refused', () => {
  for (const bad of ['', null, '12345', 'abc', '1234567890123456']) assert.equal(chatId(bad), null);
});

test('token must match exactly', () => {
  assert.equal(sameToken('x'.repeat(30), 'x'.repeat(30), timingSafeEqual), true);
  assert.equal(sameToken('x'.repeat(29), 'x'.repeat(30), timingSafeEqual), false);
  assert.equal(sameToken(undefined, 'x'.repeat(30), timingSafeEqual), false);
});
