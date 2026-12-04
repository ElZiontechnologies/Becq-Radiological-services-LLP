import { daysBetween, esc, fmtDate, fmtMonth } from '../core.js';

export const number = new Intl.NumberFormat('en-IN').format;
export const percent = (value, total) => total ? new Intl.NumberFormat('en-IN', {
  style: 'percent', maximumFractionDigits: 1
}).format(value / total) : '0%';
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format;
const totalOf = (items) => items.reduce((total, item) => total + item.value, 0);
const dot = (tone) => `<i class="dash-dot dash-${tone}" aria-hidden="true"></i>`;

const action = (item, className, content, hint) => {
  const attrs = `class="${className}" ${hint ? `data-hint="${esc(hint)}" aria-label="${esc(hint)}"` : ''}`;
  if (item.href) return `<a ${attrs} href="${esc(item.href)}">${content}</a>`;
  if (item.detail) return `<button ${attrs} type="button" data-detail="${esc(item.detail)}">${content}</button>`;
  return `<span ${attrs}>${content}</span>`;
};

/** Use labelled legend controls as the keyboard counterpart to the SVG segments. */
export function donut(items, unit) {
  const total = totalOf(items);
  const length = 2 * Math.PI * 48;
  let offset = 0;
  const segments = items.filter((item) => item.value > 0).map((item) => {
    const arc = item.value / total * length;
    const label = `${item.label} · ${number(item.value)} (${percent(item.value, total)})`;
    const circle = `<circle cx="62" cy="62" r="48" class="dash-segment dash-${item.tone}" stroke-dasharray="${arc} ${length}" stroke-dashoffset="${-offset}" transform="rotate(-90 62 62)" data-hint="${esc(label)}"><title>${esc(label)}</title></circle>`;
    offset += arc;
    if (item.href) return `<a tabindex="-1" aria-hidden="true" href="${esc(item.href)}">${circle}</a>`;
    return item.detail ? `<g data-detail="${esc(item.detail)}">${circle}</g>` : circle;
  }).join('');
  return `<div class="dash-donut">
    <svg viewBox="0 0 124 124" aria-hidden="true">
      <circle cx="62" cy="62" r="48" class="dash-ring"/>
      ${segments}
      <text x="62" y="61" class="dash-donut-total">${esc(number(total))}</text>
      <text x="62" y="77" class="dash-donut-unit">${esc(unit)}</text>
    </svg>
    <div class="dash-legend">${items.map((item) => action(item, 'dash-key',
      `${dot(item.tone)}<span>${esc(item.label)}</span><strong>${esc(number(item.value))}</strong><small>${percent(item.value, total)}</small>`,
      `${item.label} · ${number(item.value)} (${percent(item.value, total)})`)).join('')}</div>
  </div>`;
}

export function bars(items, { total, max = Math.max(...items.map((item) => item.value), 1), format = number } = {}) {
  return `<div class="dash-bars">${items.map((item) => {
    const label = `${item.label} · ${format(item.value)}${total ? ` (${percent(item.value, total)})` : ''}${item.note ? ` · ${item.note}` : ''}`;
    return action(item, 'dash-bar',
      `<span class="dash-bar-head"><b>${esc(item.label)}</b><strong>${esc(format(item.value))}</strong></span>
       <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" class="dash-track"/><rect width="${100 * item.value / max}" height="6" class="dash-fill dash-${item.tone}"/></svg>
       ${item.note ? `<small>${esc(item.note)}</small>` : ''}`, label);
  }).join('')}</div>`;
}

export const shiftDay = (day, count) => {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};

export function validDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day || '') && day.slice(0, 4) >= '1950' && day.slice(0, 4) <= '2100'
    && Number.isFinite(Date.parse(day)) && shiftDay(day, 0) === day;
}

export function rangeFor(preset, now) {
  const first = new Date(now.slice(0, 7) + '-01T00:00:00Z');
  const months = { month: 0, quarter: 2, half: 5 };
  if (Object.hasOwn(months, preset)) first.setUTCMonth(first.getUTCMonth() - months[preset]);
  const monday = (new Date(now + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const dates = { today: now, week: shiftDay(now, -monday), year: now.slice(0, 4) + '-01-01' };
  return { from: dates[preset] || first.toISOString().slice(0, 10), to: preset === 'week' ? shiftDay(now, 6 - monday) : now };
}

/** Short ranges use daily points, longer ranges aggregate by calendar month or year. */
export function groupByPeriod(rows, { from, to }, names, key, value) {
  const days = daysBetween(from, to);
  const size = days < 14 ? 10 : days < 730 ? 7 : 4;
  const slots = new Map();
  const format = size === 10 ? (s) => fmtDate(s).split(' ').slice(0, 2).join(' ') : size === 7 ? fmtMonth : (s) => s;
  for (let day = from; day <= to;) {
    const id = day.slice(0, size);
    slots.set(id, { label: format(id), values: Object.fromEntries(names.map((name) => [name, 0])) });
    if (size === 10) day = shiftDay(day, 1);
    else if (size === 7 && id.slice(5) !== '12') day = id.slice(0, 5) + String(Number(id.slice(5)) + 1).padStart(2, '0') + '-01';
    else day = Number(day.slice(0, 4)) + 1 + '-01-01';
  }
  for (const row of rows) {
    if (!validDay(row.day) || row.day < from || row.day > to) continue;
    const slot = slots.get(row.day.slice(0, size));
    if (slot && Object.hasOwn(slot.values, row[key])) slot.values[row[key]] += Number(row[value]) || 0;
  }
  return [...slots.values()];
}

const axisMax = (highest) => {
  const interval = 10 ** Math.floor(Math.log10(Math.max(highest / 4, 1)));
  const step = [1, 2, 5, 10].map((i) => i * interval).find((i) => i * 4 >= highest);
  return 4 * step;
};

export function plot(points, series, { kind, label, format = number, money = false }) {
  const maximum = axisMax(Math.max(0, ...points.flatMap((point) => Object.values(point.values))));
  const left = money ? 55 : 33;
  const right = 580;
  const top = 14;
  const base = 154;
  const spacing = (right - left) / points.length;
  const x = (index) => left + spacing * (index + 0.5);
  const y = (value) => base - (base - top) * value / maximum;
  const width = Math.min(16, spacing * 0.7 / series.length);
  const hint = (point) => `${point.label} · ${series.map((item) => `${item.label} ${format(point.values[item.key])}`).join(' · ')}`;
  const graph = kind === 'bar' ? points.map((point, index) => series.map((item, slot) => {
    const height = base - y(point.values[item.key]);
    return `<rect class="dash-fill dash-${item.tone}" x="${x(index) + (slot - series.length / 2) * width}" y="${base - height}" width="${Math.max(width - 1, 0.5)}" height="${height}" rx="2"/>`;
  }).join('')).join('') : series.map((item) => {
    const coords = points.map((point, index) => `${x(index)},${y(point.values[item.key])}`);
    return `<polyline class="dash-line dash-${item.tone}" points="${coords.join(' ')}"/>` + points.map((point, index) =>
      `<circle class="dash-fill dash-${item.tone}" cx="${x(index)}" cy="${y(point.values[item.key])}" r="${points.length > 20 ? 2 : 3.5}"/>`).join('');
  }).join('');
  const every = Math.ceil(points.length / 6);
  return `<div class="dash-plot">
    <div class="dash-plot-legend">${series.map((item) => `<span>${dot(item.tone)} ${esc(item.label)}</span>`).join('')}</div>
    <svg viewBox="0 0 600 184" role="group" aria-label="${esc(label)}">
      ${Array.from({ length: 5 }, (_, i) => maximum * i / 4).map((tick) => `<line class="dash-gridline" x1="${left}" y1="${y(tick)}" x2="${right}" y2="${y(tick)}"/>
      <text class="dash-y" x="${left - 7}" y="${y(tick) + 4}">${money ? '₹' : ''}${esc(compact(tick))}</text>`).join('')}
      ${graph}
      ${points.map((point, index) => `<g aria-label="${esc(hint(point))}" tabindex="0" data-hint="${esc(hint(point))}">
        <title>${esc(hint(point))}</title><rect class="dash-hit" x="${left + index * spacing}" y="${top}" width="${spacing}" height="${base - top}"/>
        ${index % every === 0 ? `<text class="dash-x" x="${x(index)}" y="176">${esc(point.label)}</text>` : ''}
      </g>`).join('')}
    </svg>
    <p class="dash-chart-tooltip" data-tooltip>Hover or focus a period for values.</p>
  </div>`;
}
