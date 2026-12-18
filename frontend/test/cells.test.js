// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGrid } from '../js/cells.js';

const want = [['Serial', 'Room'], ['A1', 'OT 1'], ['A2', 'Room, 2']];

test('cells pasted from Excel are split on tabs', () => {
  assert.deepEqual(parseGrid('Serial\tRoom\nA1\tOT 1\nA2\tRoom, 2'), want);
});

test('a comma CSV keeps commas inside quoted cells', () => {
  assert.deepEqual(parseGrid('Serial,Room\nA1,OT 1\nA2,"Room, 2"'), want);
});

test('a semicolon CSV, as Excel writes it in many countries', () => {
  assert.deepEqual(parseGrid('Serial;Room\nA1;OT 1\nA2;Room, 2'), want);
});

test('a byte order mark and Windows line endings are ignored', () => {
  assert.deepEqual(parseGrid('\uFEFFSerial,Room\r\nA1,OT 1\r\nA2,"Room, 2"\r\n'), want);
});

test('quoted cells keep line breaks and doubled quotes', () => {
  assert.deepEqual(parseGrid('Serial,Note\nA1,"line 1\nsaid ""ok"""'), [['Serial', 'Note'], ['A1', 'line 1\nsaid "ok"']]);
});
