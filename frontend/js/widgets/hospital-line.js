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
