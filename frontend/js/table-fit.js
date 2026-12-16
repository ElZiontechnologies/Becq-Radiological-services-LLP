/*
 * Tables that fit the screen. On a laptop or desktop (wider than 900px) a list whose columns run past the right edge
 * (the ULR register on a 1366px laptop, invoices on a small one) is brought into view in up to three steps:
 *   1. long text wraps (names, addresses, equipment); short values, amounts, badges and buttons stay on one line;
 *   2. if that is not enough, dates and other short values with spaces wrap too; codes and numbers never break;
 *   3. if it still does not fit, the table scrolls sideways with its last column (actions, reminders) held at the right.
 * A table that already fits is left exactly as it was. Phones and tablets keep their card layout (css/mobile.css).
 */

const WRAP = 'fit-wrap';
const TIGHT = 'fit-tight';
const STICK = 'fit-stick';
const KEEP = 'fit-keep';
/** Values this short stay on one line: dates ("17 Dec 2026"), request and ULR numbers, amounts. */
const SHORT = 18;

const desktop = () => window.matchMedia('(min-width: 901px)').matches;
const tooWide = (wrap) => wrap.scrollWidth > wrap.clientWidth + 2;

/** Step 1 keeps every short value on one line; step 2 (tight) only the ones with no space in them (codes, numbers). */
function markShort(table, tight) {
  table.querySelectorAll('tbody td').forEach((td) => {
    const text = td.textContent.replace(/\s+/g, ' ').trim();
    td.classList.toggle(KEEP, text.length <= SHORT && (!tight || !text.includes(' ')));
  });
}

function fit(wrap) {
  const table = wrap.querySelector(':scope > table');
  if (!table) return;
  // Measure as drawn: undo every step first, so a wider window gives the table back its one-line rows.
  table.classList.remove(WRAP, TIGHT, STICK);
  if (!desktop() || !tooWide(wrap)) return;
  // 1. Long text wraps.
  markShort(table, false);
  table.classList.add(WRAP);
  if (!tooWide(wrap)) return;
  // 2. Dates and other short values with spaces wrap too; codes and numbers never break.
  markShort(table, true);
  table.classList.add(TIGHT);
  if (!tooWide(wrap)) return;
  // 3. Still wider than the screen: it scrolls sideways, with its last column (actions, reminders) held at the right edge.
  table.classList.add(STICK);
}

export function fitTables() {
  if (typeof document === 'undefined' || document.documentElement.hasAttribute('data-table-fit')) return;
  document.documentElement.setAttribute('data-table-fit', '');
  const view = document.getElementById('view');
  if (!view) return;
  let queued = false;
  const run = () => {
    queued = false;
    view.querySelectorAll('.tbl-wrap').forEach(fit);
  };
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(run); } };
  // Only new rows or tables matter, not the class this module sets itself.
  new MutationObserver((changes) => {
    if (changes.some((c) => c.type === 'childList' && [...c.addedNodes, ...c.removedNodes].some((n) => n.nodeType === 1))) later();
  }).observe(view, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  // The sidebar opening narrows the page without a window resize.
  if ('ResizeObserver' in window) new ResizeObserver(later).observe(view);
  later();
}
