/*
 * Hospital timeline strip: months across, today as a red line, an icon on each day something happened or is planned,
 * and a blue bar while a request was open. The geometry functions are pure, so `node --test` checks them without a page.
 */

const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Days since 1970 for "YYYY-MM-DD", in UTC so a time zone never moves a day. */
export const dayNum = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
};
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** About two thirds of the window lies before this month, one third after: [from, to). */
export function lineWindow(today, months) {
  const [y, m] = today.split('-').map(Number);
  const past = Math.round(months * 2 / 3);
  return { from: isoOf(Date.UTC(y, m - 1 - past, 1)), to: isoOf(Date.UTC(y, m - 1 - past + months, 1)) };
}

const pct = (day, from, to) => (dayNum(day) - dayNum(from)) / (dayNum(to) - dayNum(from)) * 100;

/** A label at the start of each month; January and the first month carry the year. */
export function monthTicks(from, to) {
  const ticks = [];
  let [y, m] = from.split('-').map(Number);
  for (let day = from; day < to; day = isoOf(Date.UTC(y, m - 1, 1))) {
    ticks.push({ day, left: pct(day, from, to), label: MONTHS[m - 1] + (m === 1 || day === from ? ' ' + y : '') });
    m += 1;
    if (m === 13) { m = 1; y += 1; }
  }
  return ticks;
}

/**
 * Events inside the window, grouped into stacks: events on days closer than `gap` percent share one stack, so icons
 * never cover each other. Each stack keeps its events newest last, and sits at its first event's day.
 */
export function stacks(items, from, to, gap = 1.6) {
  const inside = items.filter((e) => e.day && e.day >= from && e.day < to).sort((a, b) => a.day.localeCompare(b.day));
  const out = [];
  for (const e of inside) {
    const left = pct(e.day, from, to);
    const last = out[out.length - 1];
    if (last && left - last.left < gap) last.events.push(e);
    else out.push({ left, day: e.day, events: [e] });
  }
  return out;
}

/** How long each request was open, clipped to the window; an open request runs to today. */
export function requestBars(items, from, to, today) {
  return items.filter((e) => e.type === 'REQUEST_RAISED').map((e) => {
    const start = e.day < from ? from : e.day;
    const endDay = e.until || today;
    const end = endDay >= to ? to : endDay;
    return { requestId: e.requestId, open: !e.until, left: pct(start, from, to), width: Math.max(pct(end, from, to) - pct(start, from, to), 0.4), start, end };
  }).filter((b) => b.start < to && b.end >= from);
}

export const todayLeft = (today, from, to) => pct(today, from, to);

/** The narrowest and widest windows a zoom can reach, in days. */
export const MIN_DAYS = 14;
export const MAX_DAYS = 1095;

/**
 * Zooms the window by `factor` (below 1 zooms in) and keeps the day under the pointer where it is:
 * `anchor` is the pointer's place across the strip, 0 to 1.
 */
export function zoomWindow(view, factor, anchor = 0.5) {
  const from = dayNum(view.from);
  const span = dayNum(view.to) - from;
  const next = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(span * factor)));
  const start = Math.round(from + span * anchor - next * anchor);
  return { from: isoOf(start * DAY), to: isoOf((start + next) * DAY) };
}

/** Moves the window by whole days, earlier when `days` is below 0. */
export function panWindow(view, days) {
  const d = Math.round(days);
  return { from: isoOf((dayNum(view.from) + d) * DAY), to: isoOf((dayNum(view.to) + d) * DAY) };
}

/**
 * Labels that suit the zoom: months for a long window, Mondays (and the 1st) for a few months, every day for a month
 * or less. `major` marks the start of a month.
 */
export function timeTicks(from, to) {
  const start = dayNum(from);
  const end = dayNum(to);
  const span = end - start;
  if (span > 120) return monthTicks(from, to).map((t) => ({ ...t, major: true }));
  const ticks = [];
  for (let d = start; d < end; d++) {
    const iso = isoOf(d * DAY);
    const [, m, day] = iso.split('-').map(Number);
    const first = day === 1;
    if (span > 31 && !first && new Date(d * DAY).getUTCDay() !== 1) continue;
    const named = span > 31 || first || d === start;
    ticks.push({ day: iso, left: pct(iso, from, to), label: named ? `${day} ${MONTHS[m - 1]}` : String(day), major: first });
  }
  return ticks;
}

/** "1 Nov – 15 Dec 2026", the window shown, with its last day included. */
export function windowLabel(view) {
  const last = isoOf((dayNum(view.to) - 1) * DAY);
  const part = (iso, year) => {
    const [y, m, d] = iso.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}${year ? ' ' + y : ''}`;
  };
  return `${part(view.from, view.from.slice(0, 4) !== last.slice(0, 4))} – ${part(last, true)}`;
}
