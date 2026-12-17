// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indianDay, maskDmy, parseDmy, toDmy } from '../js/dmy.js';

test('an ISO date shows as day / month / year', () => {
  assert.equal(toDmy('2026-12-05'), '05/12/2026');
  assert.equal(toDmy(''), '');
  assert.equal(toDmy(null), '');
});

test('the slashes go in as the digits are typed', () => {
  assert.equal(maskDmy('0'), '0');
  assert.equal(maskDmy('05'), '05');
  assert.equal(maskDmy('051'), '05/1');
  assert.equal(maskDmy('05122026'), '05/12/2026');
  assert.equal(maskDmy('051220261'), '05/12/2026');
});

test('a typed slash closes a one-digit day or month', () => {
  assert.equal(maskDmy('5/'), '5/');
  assert.equal(maskDmy('5/1/2026'), '5/1/2026');
  assert.equal(maskDmy('05/12/2026'), '05/12/2026');
  assert.equal(maskDmy('/5'), '5');
});

test('day / month / year reads as an ISO date', () => {
  assert.equal(parseDmy('05/12/2026'), '2026-12-05');
  assert.equal(parseDmy('5/1/2026'), '2026-01-05');
  assert.equal(parseDmy('05-12-2026'), '2026-12-05');
  assert.equal(parseDmy('05.12.2026'), '2026-12-05');
  assert.equal(parseDmy('2026-12-05'), '2026-12-05');
});

test('empty is empty, and a half-typed or impossible date is not a date', () => {
  assert.equal(parseDmy(''), '');
  assert.equal(parseDmy('  '), '');
  assert.equal(parseDmy('05/12'), null);
  assert.equal(parseDmy('05/12/202'), null);
  assert.equal(parseDmy('31/02/2026'), null);
  assert.equal(parseDmy('00/12/2026'), null);
  assert.equal(parseDmy('12/13/2026'), null);
  assert.equal(parseDmy('29/02/2028'), '2028-02-29');
});

test('a point in time shows the day it was in India, a plain date is kept', () => {
  assert.equal(indianDay('2026-12-16T23:40:00Z'), '2026-12-17');
  assert.equal(indianDay('2026-12-16T23:40:00.123456+00:00'), '2026-12-17');
  assert.equal(indianDay('2026-12-17T05:10:00+05:30'), '2026-12-17');
  assert.equal(indianDay('2026-12-16T18:29:00Z'), '2026-12-16');
  assert.equal(indianDay('2026-12-16'), '2026-12-16');
  assert.equal(indianDay(null), '');
});
