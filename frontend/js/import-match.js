/* Matches the columns of someone else's Excel sheet to our fields. Kept free of the page so node --test can run it. */

/** "Ins. eLORA No." → "inselorano". */
export const norm = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Columns that only number the rows of a sheet. */
const ROW_NUMBERS = new Set(['sl', 'slno', 'sno', 'srno', 'sr', 'no', 'num', 'rowno', 'serialnumberofrow', 's']);

/** How alike two words are, 0..1, by shared letter pairs (Dice). Catches "Pincod", "Adress", "Hospital nam". */
function alike(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const pairs = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) || 0) + 1); return m; };
  const pa = pairs(a);
  const pb = pairs(b);
  let shared = 0;
  for (const [k, n] of pa) shared += Math.min(n, pb.get(k) || 0);
  return (2 * shared) / (a.length + b.length - 2);
}

/** How sure we are that `header` holds `field`, 0..100. */
export function score(header, field) {
  const h = norm(header);
  if (!h || ROW_NUMBERS.has(h)) return 0;
  const names = [field.key, field.label, ...(field.aliases || [])].map(norm).filter(Boolean);
  let best = 0;
  for (const name of names) {
    if (h === name) return 100;
    // A longer word found inside the heading is a surer sign ("hospitalname" in "nameofthehospitalname").
    if (name.length >= 4 && h.includes(name)) best = Math.max(best, 50 + Math.min(name.length, 30));
    if (h.length >= 4 && name.includes(h)) best = Math.max(best, 45 + Math.min(h.length, 20));
    const a = alike(h, name);
    if (a >= 0.6) best = Math.max(best, Math.round(80 * a));
  }
  return best;
}

/**
 * Our field for every column: remembered choices first, then the surest guesses, each field used once.
 * Returns [{ field: key or '', how: 'saved' | 'auto' | '' }], one per header.
 */
export function guess(headers, fields, saved = {}) {
  const result = headers.map(() => ({ field: '', how: '' }));
  const taken = new Set();
  const keys = new Set(fields.map((f) => f.key));
  headers.forEach((h, i) => {
    const s = saved[norm(h)];
    if (s === undefined || (s && (!keys.has(s) || taken.has(s)))) return;
    result[i] = { field: s, how: 'saved' };
    if (s) taken.add(s);
  });
  const pairs = [];
  headers.forEach((h, i) => {
    if (result[i].how) return;
    for (const f of fields) {
      const sc = score(h, f);
      if (sc >= 45) pairs.push({ i, key: f.key, sc });
    }
  });
  pairs.sort((a, b) => b.sc - a.sc || a.i - b.i);
  const done = new Set();
  for (const p of pairs) {
    if (done.has(p.i) || taken.has(p.key)) continue;
    result[p.i] = { field: p.key, how: 'auto' };
    done.add(p.i);
    taken.add(p.key);
  }
  return result;
}

/** The row that holds the headings: the first of the top rows that is nearly as full as the fullest one. */
export function headingRow(grid) {
  const top = grid.slice(0, 15);
  const filled = top.map((r) => r.filter((c) => String(c).trim() !== '').length);
  const most = Math.max(0, ...filled);
  const at = filled.findIndex((n) => n >= Math.max(2, Math.ceil(most * 0.6)));
  return at < 0 ? 0 : at;
}

/** Rows under the heading row, empty ones left out, each with its row number in the sheet (1-based). */
export function bodyRows(grid, at) {
  return grid.map((cells, i) => ({ n: i + 1, cells: cells || [] }))
    .slice(at + 1)
    .filter((r) => r.cells.some((c) => String(c ?? '').trim() !== ''));
}

/** One row for the server: our field keys with the row's values (several columns for one field are joined). */
export function toRecord(row, mapping) {
  const out = {};
  mapping.forEach((key, i) => {
    const value = String(row[i] ?? '').trim();
    if (!key || !value) return;
    out[key] = out[key] ? `${out[key]}, ${value}` : value;
  });
  return out;
}
