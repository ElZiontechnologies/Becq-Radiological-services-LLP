// Popup forms and paging shared by the Compliance tables.

export const PAGE_SIZE = 20;

/** The rows of one page, and the bar under the table (empty when everything fits on one page). */
export function paginate(rows, wanted) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, wanted), pages);
  const from = (page - 1) * PAGE_SIZE;
  const shown = rows.slice(from, from + PAGE_SIZE);
  const bar = pages > 1
    ? `<div class="co-pager"><span class="co-sub">${from + 1}–${from + shown.length} of ${rows.length}</span>
       <button class="btn sm" data-page="${page - 1}"${page === 1 ? ' disabled' : ''}>Previous</button>
       <span class="co-sub">Page ${page} of ${pages}</span>
       <button class="btn sm" data-page="${page + 1}"${page === pages ? ' disabled' : ''}>Next</button></div>`
    : '';
  return { page, shown, bar };
}

/** Shows the form in a popup. host is emptied to close it; Esc closes it too. */
export function openDialog(host, formHtml) {
  host.innerHTML = `<dialog class="co-dialog">${formHtml}</dialog>`;
  const dialog = host.querySelector('dialog');
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog.querySelector('form');
}
