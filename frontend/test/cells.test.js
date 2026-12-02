// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCells } from '../js/cells.js';

const want = [{ Serial: 'A1', Room: 'OT 1' }, { Serial: 'A2', Room: 'Room, 2' }];

test('cells pasted from Excel are split on tabs', () => {
  assert.deepEqual(parseCells('Serial\tRoom\nA1\tOT 1\nA2\tRoom, 2'), want);
});

test('a comma CSV keeps commas inside quoted cells', () => {
  assert.deepEqual(parseCells('Serial,Room\nA1,OT 1\nA2,"Room, 2"'), want);
});

test('a semicolon CSV, as Excel writes it in many countries', () => {
  assert.deepEqual(parseCells('Serial;Room\nA1;OT 1\nA2;Room, 2'), want);
});

test('a byte order mark and Windows line endings are ignored', () => {
  assert.deepEqual(parseCells('\uFEFFSerial,Room\r\nA1,OT 1\r\nA2,"Room, 2"\r\n'), want);
});

test('quoted cells keep line breaks and doubled quotes', () => {
  assert.deepEqual(parseCells('Serial,Note\nA1,"line 1\nsaid ""ok"""'), [{ Serial: 'A1', Note: 'line 1\nsaid "ok"' }]);
});
