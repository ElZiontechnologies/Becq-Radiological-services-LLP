// Pure test of the skyline's grid, no browser: node --test frontend/e2e/skyline.test.js
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGrid, dayLabel, dayMs } from '../js/widgets/skyline.js';

test('a Monday start has no past days', () => {
  const g = buildGrid({ start: '2026-11-30' });
  assert.equal(g.cells.length, 365);
  assert.equal(g.weeks, 53);
  assert.equal(g.todayIndex, 0);
  assert.equal(g.cells[0].today, true);
  assert.equal(g.cells.at(-1).date, '2027-11-29');
  assert.equal(g.cells.some((c) => c.past), false);
});

test('the same date given twice is added up', () => {
  const g = buildGrid({ start: '2026-11-30', data: [{ date: '2026-12-01', count: 2, detail: 'KG' }, { date: '2026-12-01', count: 1, detail: 'Apollo' }] });
  assert.equal(g.cells[1].count, 3);
  assert.equal(g.cells[1].detail, 'KG, Apollo');
  assert.equal(g.total, 3);
});

test('days before a Wednesday start are past and empty', () => {
  const g = buildGrid({ start: '2026-12-02', data: [{ date: '2026-11-30', count: 9 }] });
  assert.deepEqual(g.cells.slice(0, 3).map((c) => [c.date, c.past, c.count]), [['2026-11-30', true, 0], ['2026-12-01', true, 0], ['2026-12-02', false, 0]]);
  assert.equal(g.todayIndex, 2);
  assert.equal(g.total, 0);
});

test('levels and heights follow the counts', () => {
  const data = [1, 2, 3, 4].map((count, i) => ({ date: `2026-12-0${i + 1}`, count }));
  const g = buildGrid({ start: '2026-12-01', data });
  assert.deepEqual(g.cells.slice(g.todayIndex, g.todayIndex + 5).map((c) => c.level), [1, 2, 3, 4, 0]);
  assert.ok(Math.abs(g.cells[g.todayIndex + 3].height - 7.6) < 1e-9);
  assert.equal(g.cells[g.todayIndex + 4].height, 0.2);
});

test('one exceptional day does not hide the others', () => {
  const data = Array.from({ length: 40 }, (_, i) => ({ date: new Date(dayMs('2026-12-01') + i * 86400000).toISOString().slice(0, 10), count: i === 0 ? 100 : 4 }));
  const g = buildGrid({ start: '2026-12-01', data });
  assert.equal(g.cells[g.todayIndex + 1].level, 4);
});

test('dates read the Indian way', () => assert.equal(dayLabel('2027-05-12'), 'Wed, 12 May, 2027'));
