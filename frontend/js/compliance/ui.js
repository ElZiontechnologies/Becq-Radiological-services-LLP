// Popup forms and file cells shared by the Compliance tables.

import { drawPdf } from './pdf.js';
import { del, modal, warning } from '../core.js';

/** Shows content in a popup. host is emptied to close it; Esc closes it too. */
function openPopup(host, html, className = '') {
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
const downloadButton = (x, esc) => `<a class="btn sm co-download" href="/api/files/${x.fileId}" download title="Download" aria-label="Download ${esc(x.fileName)}">${CLOUD}</a>`;

const svg = (path) => `<svg class="co-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const TRASH = svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>');
const PLUS = svg('<path d="M12 5v14M5 12h14"/>');

/** Shows the uploaded image or PDF in a popup card. */
export async function viewFile(host, x, title, esc) {
  const isPdf = /\.pdf$/i.test(x.fileName);
  const dialog = openPopup(host, `<div class="co-preview"><div class="co-card-head"><h3>${esc(title)}</h3>
    <div class="co-actions">${downloadButton(x, esc)}<button class="btn sm" data-close autofocus>Close</button></div></div>
    <div data-file>${isPdf ? '' : `<img class="co-image" src="/api/files/${x.fileId}" alt="Certificate">`}</div></div>`, 'co-viewer');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  if (!isPdf) return;
  const box = dialog.querySelector('[data-file]');
  box.className = 'co-loading';
  box.textContent = 'Opening…';
  try {
    const free = await drawPdf(box, `/api/files/${x.fileId}`);
    if (dialog.isConnected) dialog.addEventListener('close', free);
    else free();
  } catch (_) {
    if (!dialog.isConnected) return;
    box.className = 'co-error';
    box.textContent = "This file can't be shown here. Use the download button.";
  }
}

/**
 * The uploaded file in a table cell: View, download and delete; or a plus button when there is no file.
 * A row with a second file gives each cell its own slot (such as "srf"), which the buttons carry.
 */
export const fileCell = (x, esc, canEdit, slot = '') => {
  const mark = slot ? ` data-slot="${slot}"` : '';
  if (!x.fileId) {
    return canEdit ? `<button class="btn sm co-add-file" data-attach="${x.id}"${mark} title="Add file" aria-label="Add file">${PLUS}</button>` : '<span class="co-sub">No file</span>';
  }
  const kind = /\.pdf$/i.test(x.fileName) ? 'PDF' : 'image';
  return `<div class="co-file-actions"><button class="btn sm" data-view="${x.id}"${mark}>View ${kind}</button>${downloadButton(x, esc)}
    ${canEdit ? `<button class="btn sm co-unfile" data-unfile="${x.id}"${mark} title="Delete file" aria-label="Delete file ${esc(x.fileName)}">${TRASH}</button>` : ''}</div>`;
};

/** Popup with a drop area: drop a file on it or click to choose one. upload(file) returns { ok, data }. */
function openUpload(host, upload, done) {
  const dialog = openPopup(host, `<form class="form co-form" novalidate><h4>Add file</h4>
    <label class="co-drop">${PLUS}<b data-name>Drag and drop a file here</b><span class="co-sub">or click to choose · PDF, JPG, PNG up to 2 MB</span>
    <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" class="co-drop-input"></label>
    <div class="err" data-err></div><div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save disabled>Upload</button></div></form>`);
  const form = dialog.querySelector('form');
  const zone = form.querySelector('.co-drop');
  const input = form.querySelector('input');
  const error = form.querySelector('[data-err]');
  const save = form.querySelector('[data-save]');
  let file = null;

  const pick = (f) => {
    file = f && f.size <= MAX_FILE_BYTES ? f : null;
    error.textContent = f && !file ? TOO_LARGE : '';
    form.querySelector('[data-name]').textContent = file ? file.name : 'Drag and drop a file here';
    save.disabled = !file;
  };
  input.addEventListener('change', () => pick(input.files[0]));
  // A file dropped anywhere on the popup must not make the browser open it and leave the app
  dialog.addEventListener('dragover', (e) => e.preventDefault());
  dialog.addEventListener('drop', (e) => e.preventDefault());
  zone.addEventListener('dragover', () => zone.classList.add('over'));
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { zone.classList.remove('over'); pick(e.dataTransfer.files[0]); });
  form.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!file) return;
    save.disabled = true;
    try {
      const r = await upload(file);
      if (r.ok) { dialog.close(); done(); return; }
      error.textContent = (r.data && r.data.error) || 'Could not upload.';
    } catch (_) {
      error.textContent = "Can't reach the server. Try again.";
    }
    save.disabled = false;
  });
}

/**
 * Connects the plus and delete-file buttons of a table. o = { rows, base, host, api, sendForm, reload }.
 * A button with a slot (such as "srf") works on the row's second file: row.srfFileName, /{id}/srf-file.
 */
export function wireFiles(table, o) {
  const path = (id, slot) => `${o.base}/${id}/${slot ? `${slot}-file` : 'file'}`;
  table.querySelectorAll('[data-attach]').forEach((b) => b.addEventListener('click', () => openUpload(o.host(), (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return o.sendForm(path(b.dataset.attach, b.dataset.slot), 'PUT', fd);
  }, o.reload)));
  table.querySelectorAll('[data-unfile]').forEach((b) => b.addEventListener('click', async () => {
    const row = o.rows.find((x) => x.id === Number(b.dataset.unfile));
    const name = b.dataset.slot ? row[`${b.dataset.slot}FileName`] : row.fileName;
    modal({
      title: 'Delete this file', submit: 'Delete this file', danger: true, body: warning(`The file ${name} will be deleted. The record stays.`),
      onSubmit: async () => { await del(path(row.id, b.dataset.slot)); o.reload(); }
    });
  }));
}
