// node --test "frontend/test/*.test.js"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DAYS, MIN_DAYS, dayNum, lineWindow, monthTicks, panWindow, requestBars, stacks, timeTicks, todayLeft, windowLabel, zoomWindow } from '../js/widgets/hospital-line.js';

const span = (v) => dayNum(v.to) - dayNum(v.from);

test('zooming in keeps the day under the pointer in place and never goes past the limits', () => {
  const view = { from: '2026-08-01', to: '2027-02-01' };
  const zoomed = zoomWindow(view, 0.5, 0.75);
  assert.equal(span(zoomed), Math.round(span(view) / 2));
  const at = (v, f) => dayNum(v.from) + span(v) * f;
  assert.ok(Math.abs(at(zoomed, 0.75) - at(view, 0.75)) <= 1);
  let v = view;
  for (let i = 0; i < 20; i++) v = zoomWindow(v, 0.5, 0.5);
  assert.equal(span(v), MIN_DAYS);
  for (let i = 0; i < 20; i++) v = zoomWindow(v, 2, 0.5);
  assert.equal(span(v), MAX_DAYS);
});

test('panning moves both ends by whole days', () => {
  assert.deepEqual(panWindow({ from: '2026-11-01', to: '2026-12-01' }, -10.4), { from: '2026-10-22', to: '2026-11-21' });
});

test('labels follow the zoom: months, then Mondays, then every day', () => {
  assert.equal(timeTicks('2026-08-01', '2027-02-01').length, 6);
  const weeks = timeTicks('2026-11-01', '2027-01-01');
  assert.ok(weeks.every((t) => t.day.endsWith('-01') || new Date(t.day + 'T00:00:00Z').getUTCDay() === 1));
  assert.equal(weeks.find((t) => t.day === '2026-12-01').major, true);
  const days = timeTicks('2026-11-25', '2026-12-09');
  assert.equal(days.length, 14);
  assert.deepEqual(days.slice(0, 2).map((t) => t.label), ['25 Nov', '26']);
  assert.equal(days.find((t) => t.day === '2026-12-01').label, '1 Dec');
});

test('the window label includes its last day', () => {
  assert.equal(windowLabel({ from: '2026-11-01', to: '2026-12-16' }), '1 Nov – 15 Dec 2026');
  assert.equal(windowLabel({ from: '2026-11-01', to: '2027-01-11' }), '1 Nov 2026 – 10 Jan 2027');
});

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
    { type: 'MACHINE_ADDED', day: '2025-01-01' }, { type: 'QA_DUE', day: null }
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
