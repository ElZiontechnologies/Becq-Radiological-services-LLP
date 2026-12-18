/* Dates as people here write them: day / month / year. The app stores and sends ISO dates (2026-12-05); these turn
   them into "05/12/2026" for the date fields and back. No DOM, so node --test can check them. */

/** "2026-12-05" as "05/12/2026"; anything that is not an ISO date as ''. */
export function toDmy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/**
 * What is being typed, with the slashes put in: "0512" -> "05/12", "5/" -> "5/", "05122026" -> "05/12/2026".
 * A slash (or "." "-" or a space) closes the day or month early, so "5/12/2026" works as well.
 */
export function maskDmy(text) {
  const parts = ['', '', ''];
  let at = 0;
  for (const ch of String(text)) {
    if (ch >= '0' && ch <= '9') {
      if (at < 2 && parts[at].length === 2) at += 1;
      if (parts[at].length === (at === 2 ? 4 : 2)) break;
      parts[at] += ch;
    } else if (at < 2 && parts[at]) {
      at += 1;
    }
  }
  return parts.slice(0, at + 1).join('/');
}

/** "5/12/2026", "05-12-2026" or "2026-12-05" as "2026-12-05"; '' when empty; null when not (yet) a real date. */
export function parseDmy(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  let d;
  let m;
  let y;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4})$/.exec(t);
  if (iso) [, y, m, d] = iso.map(Number);
  else if (dmy) [, d, m, y] = dmy.map(Number);
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The date in India of what the server sent, as YYYY-MM-DD. A plain date is kept; a point in time ("…Z" or "+00:00")
 * is turned into the day it was in India, which until 05:30 is one day after its UTC date.
 */
export function indianDay(value) {
  const text = String(value || '');
  if (!/T\d\d:\d\d.*(Z|[+-]\d\d(:?\d\d)?)$/.test(text)) return text.slice(0, 10);
  return new Date(new Date(text).getTime() + 19800000).toISOString().slice(0, 10);
}
