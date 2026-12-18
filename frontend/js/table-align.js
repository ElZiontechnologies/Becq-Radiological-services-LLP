/*
 * One alignment rule for every table in the app: column names in the middle, the data under them at the left
 * (css/lists.css, .al-on).
 * Each column is also marked with what it holds, so that when long text has to wrap (js/table-fit.js) amounts, badges
 * and buttons stay on one line:
 *   - al-l: text, names, addresses, codes, serial numbers and dates (and anything mixed);
 *   - al-r: amounts and plain numbers (₹, digits, commas, decimals, %);
 *   - al-c: tick boxes, the "#" / S.No column, short status badges, switches and action buttons.
 * Columns are looked at once their rows are drawn, and again when the rows change. Printed documents (the QA report,
 * the invoice) and the readings grids of a QA test keep their own layout.
 */

const SKIP = '.page, .tt, .sw-items, .no-align, [data-no-align]';
const EMPTY = /^[\s–—-]*$/;
const NUMBER = /^[\s₹$€+-]*\d[\d,]*(\.\d+)?\s*%?\s*$/;

/** What one cell holds: 'skip' (empty), 'center', 'right' or 'left'. */
function kindOf(td) {
  const text = td.textContent.trim();
  // A count shown as a round chip (Units, Machines): in the middle, like a badge.
  const only = td.children.length === 1 ? td.firstElementChild : null;
  if (only && /count|units|chip|pill/.test(only.className) && only.textContent.trim() === text) return 'center';
  if (td.classList.contains('num') || td.classList.contains('right') || td.classList.contains('r')) return 'right';
  if (td.classList.contains('act-cell')) return 'center';
  const box = td.querySelector('input[type=checkbox], input[type=radio], .set-switch, .pick');
  if (box && !text) return 'center';
  if (td.querySelector('.row-act, .ra-more, .set-icon') && text.length < 3) return 'center';
  const buttons = td.querySelectorAll('button, a.btn');
  if (buttons.length && !text.replace(/\s/g, '').length) return 'center';
  if (EMPTY.test(text)) return td.children.length ? 'center' : 'skip';
  // A cell that is only a badge (or two): a status. A badge holding a sentence (the Audit log's actions) is read as
  // text, so its column lines up on the left instead of ragged down the middle.
  const badges = td.querySelectorAll('.badge');
  if (badges.length && [...badges].reduce((n, b) => n + b.textContent.trim().length, 0) >= text.replace(/\s+/g, '').length - 1) return text.length > 24 ? 'left' : 'center';
  // Long digit runs without commas are codes (PIN, phone, IDs), not amounts.
  if (/^\d{5,}$/.test(text)) return 'left';
  if (NUMBER.test(text)) return 'right';
  return 'left';
}

/** The kind of a column from its cells: one left cell makes it left; otherwise the most common kind. */
function columnKind(kinds, head) {
  const seen = kinds.filter((k) => k !== 'skip');
  const label = head.textContent.trim().toLowerCase();
  if (/^(#|s\.?\s?no\.?|sl\.?\s?no\.?)$/.test(label)) return 'center';
  if (!seen.length) return head.querySelector('input[type=checkbox]') ? 'center' : null;
  if (seen.includes('left')) return 'left';
  if (seen.every((k) => k === 'right')) return 'right';
  return 'center';
}

const CLASS = { left: 'al-l', center: 'al-c', right: 'al-r' };

function align(table) {
  if (table.closest(SKIP)) return;
  const heads = table.tHead?.rows[0]?.cells;
  const body = table.tBodies[0];
  if (!heads) return;
  table.classList.add('al-on');
  if (!body || !body.rows.length) return;
  // Nothing wraps in a grid that is typed into, so its columns need no mark.
  if (body.querySelector('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea')) return;
  const rows = [...body.rows].filter((r) => r.cells.length === heads.length).slice(0, 40);
  if (!rows.length) return;
  [...heads].forEach((th, i) => {
    const kind = columnKind(rows.map((r) => kindOf(r.cells[i])), th);
    const cls = kind && CLASS[kind];
    const cells = [th, ...[...body.rows].map((r) => (r.cells.length === heads.length ? r.cells[i] : null)).filter(Boolean)];
    cells.forEach((c) => {
      c.classList.remove('al-l', 'al-c', 'al-r');
      if (cls) c.classList.add(cls);
    });
  });
}

let queued = false;
function run() {
  queued = false;
  document.querySelectorAll('#view table, #modal table').forEach(align);
}

/** Starts watching the page: every table drawn or redrawn is aligned on the next frame. */
export function alignTables() {
  if (typeof document === 'undefined' || document.documentElement.hasAttribute('data-table-align')) return;
  document.documentElement.setAttribute('data-table-align', '');
  new MutationObserver((list) => {
    if (queued) return;
    // Only changes that add rows or tables matter, not our own class changes.
    if (!list.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('table, tr, tbody, .tbl-wrap') || n.querySelector?.('table, tr'))))) return;
    queued = true;
    requestAnimationFrame(run);
  }).observe(document.body, { childList: true, subtree: true });
  run();
}

export { kindOf, columnKind };
