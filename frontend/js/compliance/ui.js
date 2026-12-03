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

/** Shows content in a popup. host is emptied to close it; Esc closes it too. */
export function openPopup(host, html, className = '') {
  host.innerHTML = `<dialog class="co-dialog ${className}">${html}</dialog>`;
  const dialog = host.querySelector('dialog');
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}

export const openDialog = (host, formHtml) => openPopup(host, formHtml).querySelector('form');

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const TOO_LARGE = 'The file is larger than 2 MB.';

const CLOUD = '<svg class="co-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17H6.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.5 9.5a3.8 3.8 0 0 1 .5 7.5h-1"/><path d="M12 11v9M8.5 16.8 12 20.3l3.5-3.5"/></svg>';

/** The cloud button that downloads an uploaded file. */
export const downloadButton = (x, esc) => `<a class="btn sm co-download" href="/api/files/${x.fileId}" download title="Download" aria-label="Download ${esc(x.fileName)}">${CLOUD}</a>`;

/** The uploaded file in a table cell: its name, View, and a cloud button that downloads it. esc escapes HTML. */
export const fileCell = (x, viewId, esc) => (x.fileId
  ? `<div class="co-file-name">${esc(x.fileName)}</div><div class="co-file-actions"><button class="btn sm" data-view="${viewId}">View</button>
     ${downloadButton(x, esc)}</div>`
  : '<span class="co-sub">No file</span>');
