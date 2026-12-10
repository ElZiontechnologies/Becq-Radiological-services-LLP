/*
 * A tick box on every row of every list table, with one in the heading that ticks them all, for the tables whose page
 * does not draw its own (Client Dashboard, Equipment Register, Service and Accounts' invoices already do, and use
 * them for their own buttons). Ticked rows are highlighted. Tables in dialogs, the Excel upload preview and printouts
 * are left alone: they are not lists to pick from.
 *
 * The boxes are added after a table is drawn, so a page's own code never sees them: a click on one does not open the
 * row it sits in.
 */

const LISTS = 'table.tbl, table.dt';
const SKIP = 'dialog, [role="dialog"], #modal, #print, .imp, .no-ticks';

/** Adds the boxes to the tables in `root` that need them. Safe to call again: a table or row is only done once. */
export function addTicks(root) {
  root.querySelectorAll(LISTS).forEach((table) => {
    const head = table.tHead && table.tHead.rows[0];
    const body = table.tBodies[0];
    if (!head || !body || table.closest(SKIP)) return;
    // The page draws its own boxes in this table.
    if (!head.querySelector('th.row-tick') && head.querySelector('input[type="checkbox"]')) return;
    if (!head.querySelector('th.row-tick')) {
      const th = document.createElement('th');
      th.className = 'row-tick';
      th.innerHTML = '<input type="checkbox" data-tick-all aria-label="Select all rows">';
      head.prepend(th);
    }
    [...body.rows].forEach((tr) => {
      if (tr.dataset.ticked) return;
      tr.dataset.ticked = '1';
      // A one-cell row ("Nothing found", "Loading") spans the new column too.
      if (tr.cells.length === 1 && tr.cells[0].colSpan > 1) { tr.cells[0].colSpan += 1; return; }
      const td = document.createElement('td');
      td.className = 'pick row-tick';
      td.innerHTML = '<input type="checkbox" data-tick aria-label="Select this row">';
      tr.prepend(td);
    });
    sync(table);
  });
}

/** The heading box: ticked when every row is, half-ticked when some are. */
function sync(table) {
  const all = table.querySelector('th.row-tick [data-tick-all]');
  if (!all) return;
  const boxes = [...table.querySelectorAll('td.row-tick [data-tick]')];
  const on = boxes.filter((b) => b.checked).length;
  all.checked = on > 0 && on === boxes.length;
  all.indeterminate = on > 0 && on < boxes.length;
  all.disabled = !boxes.length;
}

/** Wire once, with the page area. */
export function wireTicks(view) {
  // Capture, so the row's own click (open the record) never sees a click on its box.
  view.addEventListener('click', (e) => {
    const cell = e.target.closest('td.row-tick, th.row-tick');
    if (!cell) return;
    e.stopPropagation();
    // A click beside the box, in its cell, ticks it too.
    const box = cell.querySelector('input');
    if (e.target !== box && box && !box.disabled) { box.checked = !box.checked; box.dispatchEvent(new Event('change', { bubbles: true })); }
  }, true);
  view.addEventListener('change', (e) => {
    const table = e.target.closest('table');
    if (!table) return;
    if (e.target.matches('[data-tick-all]')) {
      table.querySelectorAll('td.row-tick [data-tick]').forEach((b) => { b.checked = e.target.checked; });
    }
    if (e.target.matches('[data-tick-all], [data-tick]')) sync(table);
  });
}
