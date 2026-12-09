// Compliance module (Module 10). Rendered into #view by app.js when the route is #compliance.
// No inline styles: the Content Security Policy only allows the app's own stylesheets.

import { renderInstruments } from './instruments.js';
import { findTestReports } from './testReports.js';
import { MAX_FILE_BYTES, TOO_LARGE, fileCell, openDialog, viewFile, wireFiles } from './ui.js';
import { growingList } from './list.js';
import { confirmDelete, rowActions, wireRowActions } from '../views/datatable.js';
import { debounce, del, pageHead, query, searchBox, skeleton } from '../core.js';
import { uploadCard, wireUploadCards } from '../upload-card.js';

/** The equipment types of a certificate; the codes match the Equipment Register. */
const TYPE_LABELS = {
  FIXED_RADIOGRAPHY: 'Fixed Radiography', MOBILE_PORTABLE_RADIOGRAPHY: 'Mobile & Portable Radiography', C_ARM: 'C-Arm',
  CATH_LAB: 'Cath Lab', MAMMOGRAPHY: 'Mammography', IOPA: 'IOPA (Intra-oral)', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD'
};

const EDIT_ROLES = ['ADMIN'];
const STATUS_LABEL = { VALID: 'Valid', EXPIRING: 'Expiring soon', EXPIRED: 'Expired' };

let ctx = null;       // { api, esc, me }
let pages = 1;       // how many pages of certificates are open
let search = '';     // what the search box holds
const reports = new Map();   // test reports by certificate number, from QA & Reports

const canEdit = () => EDIT_ROLES.includes(ctx.me.role);

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;   // BECQ writes dates as DD.MM.YYYY
}

function daysText(a) {
  if (a.daysLeft < 0) return `${-a.daysLeft} days ago`;
  if (a.daysLeft === 0) return 'Today';
  return `${a.daysLeft} days left`;
}

const readCookie = (name) => {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
};

async function csrfToken() {
  let token = readCookie('XSRF-TOKEN');
  if (!token) {
    const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (res.ok) token = (await res.json()).token;
  }
  return token;
}

/** multipart/form-data with the CSRF header; api() only sends JSON. */
async function sendForm(path, method, formData) {
  const res = await fetch(path, {
    method,
    body: formData,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-XSRF-TOKEN': await csrfToken() }
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty */ }
  return { ok: res.ok, status: res.status, data };
}

/** sub is the sidebar choice: aerb or instruments. */
export function renderCompliance(view, context, sub) {
  ctx = context;
  view.innerHTML = '<div id="coBody" class="co-body"></div>';
  const body = view.querySelector('#coBody');
  if (sub === 'aerb') renderAerb(body);
  else renderInstruments(body, { ctx, sendForm, canEdit: canEdit(), fmtDate, daysText });
}

/* ---------------- AERB ---------------- */

const BASE = '/api/compliance/aerb/authorisations';
const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

async function renderAerb(body) {
  body.innerHTML = pageHead('AERB', canEdit() ? '<button class="btn pri" id="coAdd">+ Add certificate</button>' : '') +
    `<div class="filters">${searchBox('Search certificate number, type or remarks', search)}</div>` +
    `<div id="coForm"></div><div id="coList">${skeleton(5)}</div><div data-preview></div>`;

  if (canEdit()) body.querySelector('#coAdd').addEventListener('click', () => openForm(body, null));
  // The search runs on the server over every certificate, not only the rows on screen.
  const type = debounce(() => loadList(body));
  body.querySelector('[data-search]').addEventListener('input', (e) => { search = e.target.value.trim(); pages = 1; type(); });
  loadList(body);
}

/** The file of a row's second place, shaped like the first so the same buttons and viewer work. */
const srfOf = (a) => ({ id: a.id, fileId: a.srfFileId, fileName: a.srfFileName });

function loadList(body) {
  const { esc, api } = ctx;
  const preview = body.querySelector('[data-preview]');
  growingList(body.querySelector('#coList'), {
    word: 'certificate', none: search ? 'No certificate matches this search.' : 'No certificates yet.', pages, keep: (n) => { pages = n; },
    heads: ['S.No', 'Type', 'Certificate no.', 'Valid from', 'Valid until', 'Status', 'AERB certificate', 'SRF form', 'Test report', ...(canEdit() ? ['Actions'] : [])],
    fetch: async (page) => {
      const r = await api(`${BASE}${query({ q: search, page })}`);
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not load certificates.');
      // What QA & Reports knows now replaces what was read before, so a removed test report disappears.
      const numbers = r.data.items.map((a) => a.certificateNo);
      numbers.forEach((no) => reports.delete(no));
      (await findTestReports(api, numbers)).forEach((x, no) => reports.set(no, x));
      return r.data;
    },
    row: (a, no) => {
      const report = reports.get(a.certificateNo);
      return `<tr>
      <td class="num">${no}</td>
      <td>${esc(TYPE_LABELS[a.authorisationType] || a.authorisationType)}${a.remarks ? `<div class="co-sub">${esc(a.remarks)}</div>` : ''}</td>
      <td class="nw">${esc(a.certificateNo)}</td>
      <td class="nw">${fmtDate(a.validFrom)}</td>
      <td class="nw">${fmtDate(a.validUntil)}<div class="co-sub">${esc(daysText(a))}</div></td>
      <td><span class="co-badge ${a.status.toLowerCase()}">${STATUS_LABEL[a.status]}</span></td>
      <td>${fileCell(a, esc, canEdit())}</td>
      <td>${fileCell(srfOf(a), esc, canEdit(), 'srf')}</td>
      <td>${report && report.fileId ? fileCell({ id: a.id, fileId: Number(report.fileId), fileName: String(report.fileName || '') }, esc, false, 'report') : '<span class="co-sub">–</span>'}</td>
      ${canEdit() ? `<td class="act-cell">${rowActions(a.certificateNo, a.id, [{ icon: 'edit', label: 'Edit', act: 'edit' }, { icon: 'delete', label: 'Delete' }])}</td>` : ''}
    </tr>`;
    },
    wire: (box, rows, reload) => {
      const find = (id) => rows.find((a) => a.id === Number(id));
      wireFiles(box, { rows, base: BASE, host: () => preview, api, sendForm, reload });
      box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        const row = find(b.dataset.view);
        const slot = b.dataset.slot;
        const file = slot === 'srf' ? srfOf(row) : slot === 'report' ? reports.get(row.certificateNo) : row;
        viewFile(preview, file, row.certificateNo, esc);
      }));
      if (canEdit()) wireRowActions(box, (id) => remove(body, find(id)), (act, id) => openForm(body, find(id)));
    }
  });
}

/** Delete with the certificate number typed, as the other modules do. */
const remove = (body, a) => confirmDelete({
  title: `Delete ${a.certificateNo}`, note: "Its AERB and SRF files are deleted too. This can't be undone.",
  word: a.certificateNo, what: 'certificate', remove: () => del(`${BASE}/${a.id}`), done: () => loadList(body)
});

/** A file field of the card; name is the form part the server reads. */
function fileField(id, name, label, current) {
  const { esc } = ctx;
  return `<div class="co-span"><label for="${id}">${label}</label>${uploadCard({ id, name, accept: FILE_TYPES, title: label, hint: 'PDF, JPG or PNG, up to 2 MB', current: current || '', compact: true })}<div class="err" data-err="${name}"></div></div>`;
}

function openForm(body, a) {
  const { esc } = ctx;
  const box = body.querySelector('#coForm');
  const v = (x) => esc(x == null ? '' : x);
  const form = openDialog(box, `<form class="form co-form" novalidate>
    <h3>${a ? 'Edit certificate' : 'Add certificate'}</h3>
    <div class="co-grid">
      <div><label for="cfType">Type</label><select id="cfType" name="authorisationType" required><option value="">Choose type</option>${Object.entries(TYPE_LABELS)
        .map(([k, l]) => `<option value="${k}"${a && a.authorisationType === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><div class="err" data-err="authorisationType"></div></div>
      <div><label for="cfNo">Certificate number</label><input id="cfNo" name="certificateNo" maxlength="20" value="${v(a && a.certificateNo)}" required><div class="err" data-err="certificateNo"></div></div>
      <div><label for="cfFrom">Valid from</label><input id="cfFrom" name="validFrom" type="date" value="${v(a && a.validFrom)}" required><div class="err" data-err="validFrom"></div></div>
      <div><label for="cfUntil">Valid until</label><input id="cfUntil" name="validUntil" type="date" value="${v(a && a.validUntil)}" required><div class="err" data-err="validUntil"></div></div>
      ${fileField('cfFile', 'file', 'AERB certificate', a && a.fileName)}
      ${fileField('cfSrf', 'srfFile', 'SRF form', a && a.srfFileName)}
      <div class="co-span"><label for="cfReport">Test report</label><input id="cfReport" value="Comes from QA &amp; Reports by the certificate number" disabled></div>
      <div class="co-span"><label for="cfRemarks">Remarks</label><input id="cfRemarks" name="remarks" maxlength="500" value="${v(a && a.remarks)}"><div class="err" data-err="remarks"></div></div>
    </div>
    <div class="err" data-err="_"></div>
    <div class="co-form-actions"><button type="button" class="btn" data-cancel>Close</button><button class="btn pri" data-save>Save</button></div>
  </form>`);
  form.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
  wireUploadCards(form);
  form.querySelector('#cfType').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
    const fd = new FormData(form);
    // Only a file that was chosen is sent; the others stay as saved.
    const sent = [];
    for (const name of ['file', 'srfFile']) {
      const file = form.querySelector(`[name=${name}]`).files[0];
      if (file && file.size > MAX_FILE_BYTES) {
        form.querySelector(`[data-err="${name}"]`).textContent = TOO_LARGE;
        return;
      }
      if (file) sent.push(name);
      else fd.delete(name);
    }
    const btn = form.querySelector('[data-save]');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const r = await sendForm(BASE + (a ? `/${a.id}` : ''), a ? 'PUT' : 'POST', fd);
      if (r.ok) {
        box.innerHTML = '';
        loadList(body);
        return;
      }
      const msg = (r.data && r.data.error) || 'Could not save. Try again.';
      // The server names a rejected file "file" whichever it was; with two files chosen it cannot be told apart.
      const field = r.data && r.data.field === 'file' && sent.length === 1 ? sent[0] : r.data && r.data.field;
      const slot = form.querySelector(`[data-err="${field}"]`) || form.querySelector('[data-err="_"]');
      slot.textContent = msg;
    } catch (_) {
      form.querySelector('[data-err="_"]').textContent = "Can't reach the server. Try again.";
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save';
    }
  });
}
