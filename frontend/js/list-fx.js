/* The page theme (css/theme.css) on every route, plus the shared list look for Client Dashboard, Equipment Register
   and ULR (css/lists.css). */
import '../css/lists.css';
import '../css/theme.css';

/** Pages, by route key, that use the shared list look. */
// Compliance (AERB and NABL) uses the same table look as the other lists.
const LIST_PAGES = new Set(['client-dashboard', 'equipment-register', 'service', 'compliance']);

/** Called on every route change: every page gets the clean white theme; the list pages also get the list look. */
export const markListPage = (view, key) => {
  view.classList.toggle('vx', LIST_PAGES.has(key));
  view.classList.add('theme');
  view.closest('.shell')?.classList.add('theme-shell');
};

const EMPTY = '–';

/** One pass over the tables and fact lists in `root`. */
function tidy(root) {
  // A cell with nothing in it ("–") is drawn faint, so the filled cells stand out.
  root.querySelectorAll('.tbl td, .tbl td small, .facts dd').forEach((el) => {
    el.classList.toggle('nil', el.childElementCount === 0 && el.textContent.trim() === EMPTY);
  });
  // A column of numbers (td.num) gets a right-aligned heading, a centred column (td.center) a centred one, so the
  // heading sits over its cells.
  root.querySelectorAll('.tbl').forEach((table) => {
    const first = table.tBodies[0] && table.tBodies[0].rows[0];
    const heads = table.tHead && table.tHead.rows[0];
    if (!first || !heads) return;
    [...heads.cells].forEach((th, i) => {
      ['num', 'center'].forEach((cls) => { if (first.cells[i] && first.cells[i].classList.contains(cls)) th.classList.add(cls); });
    });
  });
}

/** Wire once, with the page area: tables are tidied each time something is drawn in it. */
export function tidyTables(view) {
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; tidy(view); });
  }).observe(view, { childList: true, subtree: true, characterData: true });
}
