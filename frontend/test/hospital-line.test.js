// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineWindow, monthTicks, requestBars, stacks, todayLeft } from '../js/widgets/hospital-line.js';

test('six months: four before this month, this month and one after', () => {
  assert.deepEqual(lineWindow('2026-12-02', 6), { from: '2026-08-01', to: '2027-02-01' });
  assert.deepEqual(lineWindow('2026-12-02', 3), { from: '2026-10-01', to: '2027-01-01' });
  assert.deepEqual(lineWindow('2026-01-15', 12), { from: '2025-05-01', to: '2026-05-01' });
});

test('month labels start at 0 and carry the year on January and the first month', () => {
  const ticks = monthTicks('2026-11-01', '2027-02-01');
  assert.deepEqual(ticks.map((t) => t.label), ['Nov 2026', 'Dec', 'Jan 2027']);
  assert.equal(ticks[0].left, 0);
  assert.ok(ticks[2].left > ticks[1].left);
});

test('events on nearby days share one stack; events outside the window are left out', () => {
  const items = [
    { type: 'ACTIVITY', day: '2026-11-10' }, { type: 'QA_DUE', day: '2026-11-11' }, { type: 'VISIT', day: '2026-12-20' },
    { type: 'CLIENT_ADDED', day: '2025-01-01' }, { type: 'QA_DUE', day: null }
  ];
  const s = stacks(items, '2026-10-01', '2027-01-01');
  assert.equal(s.length, 2);
  assert.deepEqual(s[0].events.map((e) => e.day), ['2026-11-10', '2026-11-11']);
  assert.equal(s[1].day, '2026-12-20');
});

test('a request bar runs from raised to closed, or to today while open, and is clipped to the window', () => {
  const bars = requestBars([
    { type: 'REQUEST_RAISED', day: '2026-09-15', until: null, requestId: 1 },
    { type: 'REQUEST_RAISED', day: '2026-11-01', until: '2026-11-10', requestId: 2 },
    { type: 'REQUEST_RAISED', day: '2025-01-01', until: '2025-02-01', requestId: 3 }
  ], '2026-10-01', '2027-01-01', '2026-12-02');
  assert.deepEqual(bars.map((b) => [b.requestId, b.open, b.start, b.end]), [[1, true, '2026-10-01', '2026-12-02'], [2, false, '2026-11-01', '2026-11-10']]);
  assert.equal(bars[0].left, 0);
  assert.equal(Math.round(todayLeft('2026-12-02', '2026-10-01', '2027-01-01')), 67);
});
