// Compliance module (Module 10). Rendered into #view by app.js when the route is #compliance.
// No inline styles: the Content Security Policy only allows the app's own stylesheets.

import { renderInstruments } from './instruments.js';
import { rowMenu } from './menu.js';
import { MAX_FILE_BYTES, TOO_LARGE, fileCell, openDialog, openPopup, paginate } from './ui.js';

/** The equipment types of a certificate; the codes match the Equipment Register. */
const TYPE_LABELS = {
  FIXED_RADIOGRAPHY: 'Fixed Radiography', MOBILE_PORTABLE_RADIOGRAPHY: 'Mobile & Portable Radiography', C_ARM: 'C-Arm',
  CATH_LAB: 'Cath Lab', MAMMOGRAPHY: 'Mammography', IOPA: 'IOPA (Intra-oral)', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD'
};

const EDIT_ROLES = ['ADMIN'];
const STATUS_LABEL = { VALID: 'Valid', EXPIRING: 'Expiring soon', EXPIRED: 'Expired' };

let ctx = null;       // { api, esc, csrfToken, me }
let showInactive = false;
let page = 1;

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
  else renderInstruments(body, { ctx, sendForm, canEdit: canEdit(), fmtDate, daysText, showFile });
}

/* ---------------- AERB ---------------- */

async function renderAerb(body) {
  const { esc } = ctx;
  body.innerHTML =
    '<section class="co-card">' +
    '<div class="co-card-head"><h3>AERB certificates</h3>' +
    '<div class="co-actions">' +
    `<label class="co-check"><input type="checkbox" id="coInactive"${showInactive ? ' checked' : ''}> Show inactive</label>` +
    (canEdit() ? '<button class="btn pri sm" id="coAdd">Add certificate</button>' : '') +
    '</div></div><div id="coForm"></div><div id="coList" class="co-loading">Loading…</div></section>';

  body.querySelector('#coInactive').addEventListener('change', (e) => { showInactive = e.target.checked; page = 1; loadList(body); });
  if (canEdit()) body.querySelector('#coAdd').addEventListener('click', () => openForm(body, null));
  loadList(body);
}

async function loadList(body) {
  const { esc, api } = ctx;
  const box = body.querySelector('#coList');
  const r = await api('/api/compliance/aerb/authorisations' + (showInactive ? '?all=true' : ''));
  if (!r.ok) {
    box.className = 'co-error';
    box.textContent = (r.data && r.data.error) || 'Could not load certificates.';
    return;
  }
  const rows = r.data;
  box.className = '';
  if (!rows.length) {
    box.innerHTML = '<div class="co-empty">No certificates yet.</div>';
    return;
  }
  const view = paginate(rows, page);
  page = view.page;
  const alerts = rows.filter((a) => a.active && a.status !== 'VALID');
  box.innerHTML =
    (alerts.length
      ? `<div class="co-alert">${alerts.map((a) => `<div><b>${esc(a.certificateNo)}</b> ${a.status === 'EXPIRED' ? 'expired' : 'expires'} on ${fmtDate(a.validUntil)} (${esc(daysText(a))}).</div>`).join('')}</div>`
      : '') +
    '<div class="co-table-wrap"><table class="co-table"><thead><tr>' +
    '<th>Type</th><th>Certificate no.</th><th>Valid from</th><th>Valid until</th><th>Status</th><th>Certificate</th>' +
    (canEdit() ? '<th></th>' : '') + '</tr></thead><tbody>' +
    view.shown.map((a) => `<tr class="${a.active ? '' : 'co-inactive'}">
      <td>${esc(TYPE_LABELS[a.authorisationType] || a.authorisationType)}${a.remarks ? `<div class="co-sub">${esc(a.remarks)}</div>` : ''}</td>
      <td class="co-mono">${esc(a.certificateNo)}</td>
      <td class="co-fit">${fmtDate(a.validFrom)}</td>
      <td class="co-fit">${fmtDate(a.validUntil)}<div class="co-sub">${esc(daysText(a))}</div></td>
      <td class="co-fit">${a.active ? `<span class="co-badge ${a.status.toLowerCase()}">${STATUS_LABEL[a.status]}</span>` : '<span class="co-badge off">Inactive</span>'}</td>
      <td>${fileCell(a, a.id, esc)}</td>
      ${canEdit() ? `<td class="co-row-actions">${rowMenu(a.active
        ? `<button data-edit="${a.id}">Edit</button><button data-off="${a.id}">Deactivate</button>`
        : `<button data-on="${a.id}">Reactivate</button>`)}</td>` : ''}
    </tr>`).join('') +
    '</tbody></table></div>' + view.bar + '<div data-preview></div>';

  box.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.page); loadList(body); }));

  box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () =>
    showFile(box.querySelector('[data-preview]'), rows.find((a) => a.id === Number(b.dataset.view)))));
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () =>
    openForm(body, rows.find((a) => a.id === Number(b.dataset.edit)))));
  box.querySelectorAll('[data-off]').forEach((b) => b.addEventListener('click', () => setActive(body, b.dataset.off, false)));
  box.querySelectorAll('[data-on]').forEach((b) => b.addEventListener('click', () => setActive(body, b.dataset.on, true)));
}

/** Shows the uploaded certificate in a popup. The file is read into the page, so it never leaves the app. */
async function showFile(slot, a) {
  const { esc } = ctx;
  const dialog = openPopup(slot, `<div class="co-preview"><div class="co-card-head"><h3>${esc(a.certificateNo)} · ${esc(a.fileName)}</h3>
    <div class="co-actions" data-actions><button class="btn sm" data-close>Close</button></div></div><div data-file class="co-loading">Opening…</div></div>`, 'co-viewer');
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  const box = dialog.querySelector('[data-file]');
  let url;
  try {
    const res = await fetch(`/api/files/${a.fileId}`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    if (!dialog.open) return;   // closed while loading
    url = URL.createObjectURL(blob);
    dialog.addEventListener('close', () => URL.revokeObjectURL(url));
    box.className = '';
    box.innerHTML = blob.type === 'application/pdf'
      ? `<iframe class="co-frame" src="${url}" title="Certificate"></iframe>`
      : `<img class="co-image" src="${url}" alt="Certificate">`;
    dialog.querySelector('[data-actions]').insertAdjacentHTML('afterbegin', `<a class="btn sm" href="${url}" target="_blank" rel="noopener">Open in new tab</a>`);
  } catch (_) {
    box.className = 'co-error';
    box.textContent = 'Could not open the file. Please upload it again.';
  }
}

async function setActive(body, id, active) {
  if (!active && !confirm('Deactivate this certificate? It stays in the history and can be reactivated.')) return;
  const r = await ctx.api(`/api/compliance/aerb/authorisations/${id}/${active ? 'reactivate' : 'deactivate'}`, { method: 'POST' });
  if (!r.ok) alert((r.data && r.data.error) || 'Could not save.');
  loadList(body);
}

function openForm(body, a) {
  const { esc } = ctx;
  const box = body.querySelector('#coForm');
  const v = (x) => esc(x == null ? '' : x);
  const form = openDialog(box, `<form class="form co-form" novalidate>
    <h4>${a ? 'Edit certificate' : 'Add certificate'}</h4>
    <div class="co-grid">
      <div><label for="cfType">Type</label><select id="cfType" name="authorisationType" required><option value="">Choose type</option>${Object.entries(TYPE_LABELS)
        .map(([k, l]) => `<option value="${k}"${a && a.authorisationType === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><div class="err" data-err="authorisationType"></div></div>
      <div><label for="cfNo">Certificate number</label><input id="cfNo" name="certificateNo" maxlength="60" value="${v(a && a.certificateNo)}" required><div class="err" data-err="certificateNo"></div></div>
      <div><label for="cfFrom">Valid from</label><input id="cfFrom" name="validFrom" type="date" value="${v(a && a.validFrom)}" required><div class="err" data-err="validFrom"></div></div>
      <div><label for="cfUntil">Valid until</label><input id="cfUntil" name="validUntil" type="date" value="${v(a && a.validUntil)}" required><div class="err" data-err="validUntil"></div></div>
      <div class="co-span"><label for="cfFile">Certificate (PDF, JPG or PNG, up to 2 MB)${a && a.fileName ? ` · current: ${esc(a.fileName)}` : ''}</label><input id="cfFile" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="err" data-err="file"></div></div>
      <div class="co-span"><label for="cfRemarks">Remarks</label><input id="cfRemarks" name="remarks" maxlength="500" value="${v(a && a.remarks)}"><div class="err" data-err="remarks"></div></div>
    </div>
    <div class="err" data-err="_"></div>
    <div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save>Save</button></div>
  </form>`);
  form.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
  form.querySelector('#cfType').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
    const file = form.querySelector('#cfFile').files[0];
    if (file && file.size > MAX_FILE_BYTES) {
      form.querySelector('[data-err="file"]').textContent = TOO_LARGE;
      return;
    }
    const fd = new FormData(form);
    if (!file) fd.delete('file');
    const btn = form.querySelector('[data-save]');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const r = await sendForm('/api/compliance/aerb/authorisations' + (a ? `/${a.id}` : ''), a ? 'PUT' : 'POST', fd);
      if (r.ok) {
        box.innerHTML = '';
        loadList(body);
        return;
      }
      const msg = (r.data && r.data.error) || 'Could not save. Try again.';
      const slot = form.querySelector(`[data-err="${r.data && r.data.field}"]`) || form.querySelector('[data-err="_"]');
      slot.textContent = msg;
    } catch (_) {
      form.querySelector('[data-err="_"]').textContent = "Can't reach the server. Try again.";
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save';
    }
  });
}
