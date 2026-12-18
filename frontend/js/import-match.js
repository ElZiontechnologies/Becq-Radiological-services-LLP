/* Matches the columns of someone else's Excel sheet to our fields. Kept free of the page so node --test can run it. */

/** "Ins. eLORA No." → "inselorano". */
export const norm = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Columns that only number the rows of a sheet. */
const ROW_NUMBERS = new Set(['sl', 'slno', 'sno', 'srno', 'sr', 'no', 'num', 'rowno', 'serialnumberofrow', 's', 'sn', 'snumber']);

/** Headings that are never our data: a portal's login, notes. */
const NEVER = ['username', 'userid', 'user', 'password', 'passwd', 'pwd', 'login', 'remark', 'note', 'comment'];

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

/** The heading holds the word: anywhere, or only at its end when the word ends in $ ("no$"). */
const holds = (h, word) => (word.endsWith('$') ? h.endsWith(word.slice(0, -1)) : h.includes(word));
const wordLength = (word) => word.replace(/\$$/, '').length;

/** How much of the heading the word groups explain, 0..1, or 0 when a group has no word in it. */
function cover(h, groups) {
  let used = 0;
  for (const group of groups) {
    const found = group.filter((w) => holds(h, w)).sort((a, b) => wordLength(b) - wordLength(a))[0];
    if (!found) return 0;
    used += wordLength(found);
  }
  return Math.min(1, used / h.length);
}

/** How sure we are that `header` holds `field`, 0..100. */
export function score(header, field) {
  const h = norm(header);
  // A column the office added itself is known by its exact heading only.
  if (field.own) return h && h === norm(field.label) ? 100 : 0;
  if (!h || ROW_NUMBERS.has(h)) return 0;
  const names = [field.key, field.label, ...(field.aliases || [])].map(norm).filter(Boolean);
  if (names.includes(h)) return 100;
  if (NEVER.some((w) => h.includes(w))) return 0;
  if ((field.not || []).some((w) => holds(h, w))) return 0;
  let best = 0;
  // Every word group found in the heading ("contact" and "mobile"): the more of the heading they explain, the surer.
  for (const groups of field.has || []) {
    const c = cover(h, groups);
    if (c) best = Math.max(best, 60 + Math.round(30 * c));
  }
  for (const name of names) {
    // A longer word found inside the heading ("hospitalname" in "nameofthehospitalname").
    if (name.length >= 4 && h.includes(name)) best = Math.max(best, 50 + Math.min(name.length, 25));
    // A cut-short heading ("Hosp", "Pinc").
    if (h.length >= 4 && h.length <= 6 && name.startsWith(h)) best = Math.max(best, 45 + Math.min(h.length, 15));
    // A spelling slip keeps the length about the same; a different word of similar letters does not.
    // One heading that starts the other is another field with a word more ("Contact person" / "Contact person no").
    const w = h.replace(/\d+/g, '');
    const slip = Math.abs(h.length - name.length) <= 3 && !name.startsWith(w) && !w.startsWith(name);
    const a = slip ? alike(h, name) : 0;
    if (a >= 0.7) best = Math.max(best, Math.round(80 * a));
  }
  return best;
}

/**
 * Our field for every column: remembered choices first, then the surest guesses. Each field takes one column, except a
 * field marked `many` (Address 1 + Address 2), which takes every column that is surely it.
 * Returns [{ field: key or '', how: 'saved' | 'auto' | '' }], one per header.
 */
export function guess(headers, fields, saved = {}) {
  const result = headers.map(() => ({ field: '', how: '' }));
  const taken = new Set();
  const byKey = new Map(fields.map((f) => [f.key, f]));
  headers.forEach((h, i) => {
    const s = saved[norm(h)];
    if (s === undefined || (s && (!byKey.has(s) || (taken.has(s) && !byKey.get(s).many)))) return;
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
    if (done.has(p.i)) continue;
    if (taken.has(p.key) && !(byKey.get(p.key).many && p.sc >= 60)) continue;
    result[p.i] = { field: p.key, how: 'auto' };
    done.add(p.i);
    taken.add(p.key);
  }
  return result;
}

/** Required fields no column fills, leaving out those another column stands in for (City from District). */
export function missingFields(fields, mapping) {
  const matched = new Set(mapping.filter(Boolean));
  return fields.filter((f) => f.required && !matched.has(f.key) && !(f.fallback && matched.has(f.fallback)));
}

/** The key and field of a column the office adds as its own ("x:Beds"). The server takes labels up to 60 characters. */
export const ownField = (label) => {
  const name = String(label).replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return { key: `x:${name}`, label: name, own: true };
};

/**
 * The columns of a sheet that none of our fields took and that hold something: each can be added as a new column or
 * skipped. Row numbers, columns without a heading and passwords are not offered.
 */
export function newColumns(headers, rows, mapping) {
  return headers.map((h, i) => i).filter((i) => {
    const h = norm(headers[i]);
    return !mapping[i] && String(headers[i]).trim() && !ROW_NUMBERS.has(h) && !/passw|pwd/.test(h) &&
      rows.some((r) => !BLANK.test(String(r.cells[i] ?? '').trim()));
  });
}

/** Headings of other kinds of lists: staff, students, stock, accounts. */
const FOREIGN = ['employee', 'empname', 'empid', 'staffname', 'student', 'rollno', 'attendance', 'salary', 'payslip', 'fathername',
  'dateofbirth', 'patient', 'product', 'itemname', 'itemcode', 'price', 'quantity', 'voucher', 'ledger', 'debit', 'credit'];

/**
 * Whether the sheet is the kind of list these fields are for, so that a staff list or a price list is refused.
 * A needed column found by a vague heading ("Name") counts only together with one of the field's `proof` columns
 * (an address, a GSTIN). When a needed column is missing, at least two others and a third of the sheet must be ours:
 * then the user is asked to match it.
 */
export function related(headers, mapping, how, fields) {
  const heads = headers.map(norm).filter((h) => h && !ROW_NUMBERS.has(h));
  const matched = new Set(mapping.filter(Boolean));
  const foreign = heads.some((h) => FOREIGN.some((w) => h.includes(w)));
  if (missingFields(fields, mapping).length) return !foreign && matched.size >= 2 && matched.size * 3 >= heads.length;
  const sure = (f) => {
    const i = mapping.indexOf(f.key);
    return i >= 0 && (how[i] !== 'auto' || (score(headers[i], f) >= 60 && !(f.vague || []).includes(norm(headers[i]))));
  };
  const required = fields.filter((f) => f.required);
  return required.some(sure) || (!foreign && required.some((f) => (f.proof || []).some((k) => matched.has(k))));
}

/** How many of our fields a row of headings names. */
const fieldsIn = (row, fields) => new Set(guess(row.map((c) => String(c ?? '')), fields).map((g) => g.field).filter(Boolean)).size;

/** The sheet of a workbook that names the most of our fields; the first one with any cells when none does better. */
export function bestSheet(sheets, fields) {
  let best = Math.max(0, sheets.findIndex((s) => s.rows.some((r) => r.some((c) => c))));
  let most = 0;
  sheets.forEach((s, i) => {
    const n = s.rows.length ? fieldsIn(s.rows[headingRow(s.rows, fields)] || [], fields) : 0;
    if (n > most) { most = n; best = i; }
  });
  return best;
}

/**
 * The row that holds the headings: the first of the top rows that is nearly as full as the fullest one, unless another
 * top row names more of our fields.
 */
export function headingRow(grid, fields = []) {
  const byFill = fullRow(grid);
  if (!fields.length) return byFill;
  let best = byFill;
  let most = Math.max(1, fieldsIn(grid[byFill] || [], fields));
  grid.slice(0, 15).forEach((row, i) => {
    const n = fieldsIn(row, fields);
    if (n > most) { most = n; best = i; }
  });
  return best;
}

function fullRow(grid) {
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

/** Cells that mean "nothing here". */
const BLANK = /^(?:[-–—._\s/]*|n\s*\/?\s*a|nil|none|null|not\s*available)$/i;

/**
 * One row for the server: our field keys with the row's values (several columns for one field are joined, a blank
 * field takes its fallback's value).
 */
export function toRecord(row, mapping, fields = []) {
  const out = {};
  mapping.forEach((key, i) => {
    const value = String(row[i] ?? '').replace(/\s+/g, ' ').trim();
    if (!key || BLANK.test(value)) return;
    // A password is taken exactly as it is written, from one column.
    if (fields.some((f) => f.key === key && f.secret)) { out[key] ??= String(row[i]); return; }
    out[key] = out[key] ? `${out[key]}, ${value}` : value;
  });
  for (const f of fields) {
    if (f.fallback && !out[f.key] && out[f.fallback]) out[f.key] = out[f.fallback];
  }
  return out;
}
