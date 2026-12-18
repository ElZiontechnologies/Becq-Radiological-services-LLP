import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksKey, clean, cleanChars } from '../js/input-rules.js';

test('a phone keeps digits and phone signs only', () => {
  assert.equal(clean('phone', 'abc 98765-43210!'), '98765-43210');
  assert.equal(clean('phone', '+91 (98765) 43210'), '+91 (98765) 43210');
  assert.equal(clean('phone', '1'.repeat(30)).length, 20);
});

test('a PIN is six digits', () => {
  assert.equal(clean('pin', '63 60a01 99'), '636001');
});

test('GSTIN, PAN and IFSC are capital letters and digits', () => {
  assert.equal(clean('gstin', '33aabck1234f1z6-x'), '33AABCK1234F1Z6');
  assert.equal(clean('clientGstin', ' 33 aabck1234f1z6 '), '33AABCK1234F1Z6');
  assert.equal(clean('pan', 'aabck1234f9'), 'AABCK1234F');
  assert.equal(clean('bankIfsc', 'sbin 0001234 55'), 'SBIN0001234');
});

test('an email has no spaces', () => {
  assert.equal(clean('email', ' a b@x.com '), 'ab@x.com');
});

test('a name has no angle brackets or leading spaces', () => {
  assert.equal(clean('name', '  <b>Annai</b> Clinic'), 'bAnnai/b Clinic');
  assert.equal(clean('city', 'Salem'), 'Salem');
});

test('a client name keeps letters, numbers, spaces and a few marks', () => {
  assert.equal(cleanChars('name', 'Testtt9427429374++__**/**/*'), 'Testtt9427429374//');
  assert.equal(cleanChars('name', "  M/s. St. John's Hospital & Research (P) Ltd. - 2"), "M/s. St. John's Hospital & Research (P) Ltd. - 2");
  assert.equal(cleanChars('name', 'அன்னை கிளினிக்'), 'அன்னை கிளினிக்');
  assert.equal(cleanChars('name', 'cbe_)___'), 'cbe)');
});

test('an address also keeps # : ; and line breaks', () => {
  assert.equal(cleanChars('address', 'No. 12/3, 2nd St; Block #4: A-1\nNagar *'), 'No. 12/3, 2nd St; Block #4: A-1\nNagar ');
  assert.equal(cleanChars('name', 'a#b:c'), 'abc');
});

test('fields without a rule are left alone', () => {
  assert.equal(clean('notes', 'x < 5 & y > 2'), 'x < 5 & y > 2');
  assert.equal(clean('', 'abc'), 'abc');
});

test('a number field with a minimum of zero or more refuses a minus and an exponent', () => {
  assert.equal(blocksKey('-', '0'), true);
  assert.equal(blocksKey('e', '0.01'), true);
  assert.equal(blocksKey('5', '0'), false);
  assert.equal(blocksKey('-', ''), false);
  assert.equal(blocksKey('-', '-10'), false);
});
