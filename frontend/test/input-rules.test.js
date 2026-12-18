import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksKey, clean, cleanChars, cleanPart, keyOf } from '../js/input-rules.js';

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

test('a person, a place and a title take letters only, with the marks they use', () => {
  assert.equal(clean('person', "Dr. K. O'Neil-Raj 2"), "Dr. K. O'Neil-Raj ");
  assert.equal(clean('rsoName', 'Ravi123 Kumar!'), 'Ravi Kumar');
  assert.equal(clean('person', 'முருகன்'), 'முருகன்');
  assert.equal(clean('city', 'Coimbatore-641001'), 'Coimbatore-');
  assert.equal(clean('district', 'Tiruchirappalli (Trichy)'), 'Tiruchirappalli (Trichy)');
  assert.equal(clean('qualification', 'M.Sc. (Medical Physics), RSO 2'), 'M.Sc. (Medical Physics), RSO ');
});

test('a hospital or machine name may hold digits', () => {
  assert.equal(clean('name', 'City Heart Diagnostics 26'), 'City Heart Diagnostics 26');
  assert.equal(clean('model', 'Allengers 325 HF'), 'Allengers 325 HF');
});

test('account numbers and codes are digits; a new username is lower case', () => {
  assert.equal(clean('bankAccount', '1234 5678-90ab'), '1234567890');
  assert.equal(clean('newUsername', 'Ravi.Kumar 01!'), 'ravi.kumar01');
  assert.equal(clean('ulrPrefix', 'nablt 0926/tn'), 'NABLT0926/TN');
});

test('only the typed piece is cleaned, and leading spaces go only at the start', () => {
  assert.equal(cleanPart('person', ' A1'), ' A');
  assert.equal(cleanPart('person', ' A1', true), 'A');
  assert.equal(cleanPart('notes', 'x1 < 2'), 'x1 < 2');
});

test('a field goes by its data-rule, then its name, then its keypad', () => {
  assert.equal(keyOf({ name: 'name', dataset: { rule: 'person' } }), 'person');
  assert.equal(keyOf({ name: 'name', dataset: {} }), 'name');
  assert.equal(keyOf({ name: '', dataset: { k: 'phone' } }), 'phone');
  assert.equal(keyOf({ name: 'code', dataset: {}, inputMode: 'numeric' }), 'digits');
  assert.equal(keyOf({ name: 'username', dataset: {} }), 'username');
  assert.equal(clean(keyOf({ name: 'username', dataset: {} }), 'Admin'), 'Admin');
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
