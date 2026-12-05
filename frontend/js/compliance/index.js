// Compliance module (Module 10). Rendered into #view by app.js when the route is #compliance.
// No inline styles: the Content Security Policy only allows the app's own stylesheets.

import { renderInstruments } from './instruments.js';
import { rowMenu } from './menu.js';
import { renderTestReports } from './testReports.js';
import { MAX_FILE_BYTES, TOO_LARGE, fileCell, openDialog, viewFile, wireFiles } from './ui.js';
import { growingList } from './list.js';
import { pageHead, skeleton } from '../core.js';

/** The equipment types of a certificate; the codes match the Equipment Register. */
const TYPE_LABELS = {
  FIXED_RADIOGRAPHY: 'Fixed Radiography', MOBILE_PORTABLE_RADIOGRAPHY: 'Mobile & Portable Radiography', C_ARM: 'C-Arm',
  CATH_LAB: 'Cath Lab', MAMMOGRAPHY: 'Mammography', IOPA: 'IOPA (Intra-oral)', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD'
};

const EDIT_ROLES = ['ADMIN'];
const STATUS_LABEL = { VALID: 'Valid', EXPIRING: 'Expiring soon', EXPIRED: 'Expired' };

let ctx = null;       // { api, esc, me }
const openPages = { aerb: 1, srf: 1 };   // how many pages of each list are open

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

/* ---------------- AERB and SRF ---------------- */

/** The certificates on the AERB page. Each has its own list, form and file preview. */
const SECTIONS = [
  { kind: 'aerb', title: 'AERB', add: 'Add certificate' },
  { kind: 'srf', title: 'SRF', add: 'Add SRF certificate' }
];

const base = (s) => `/api/compliance/${s.kind}/authorisations`;

function renderAerb(body) {
  body.innerHTML = SECTIONS.map((s) => `<section class="co-section" data-section="${s.kind}"></section>`).join('') +
    '<section class="co-section" data-section="test-report"></section>';
  SECTIONS.forEach((s) => renderSection(body.querySelector(`[data-section="${s.kind}"]`), s));
  renderTestReports(body.querySelector('[data-section="test-report"]'), { ctx, fmtDate });
}

function renderSection(host, s) {
  const add = canEdit() ? `<button class="btn pri" data-add>+ ${s.add}</button>` : '';
  // The page title is the first section's; the others get the same heading without the back button.
  const head = s.kind === SECTIONS[0].kind ? pageHead(s.title, add)
    : `<div class="ph crm-ph"><div><h2>${s.title}</h2></div><div class="actions">${add}</div></div>`;
  host.innerHTML = head + `<div data-form></div><div data-list>${skeleton(5)}</div><div data-preview></div>`;
  if (canEdit()) host.querySelector('[data-add]').addEventListener('click', () => openForm(host, s, null));
  loadList(host, s);
}

function loadList(host, s) {
  const { esc, api } = ctx;
  const preview = host.querySelector('[data-preview]');
  growingList(host.querySelector('[data-list]'), {
    word: 'certificate', none: 'No certificates yet.', pages: openPages[s.kind], keep: (n) => { openPages[s.kind] = n; },
    heads: ['S.No', 'Type', 'Certificate no.', 'Valid from', 'Valid until', 'Status', 'Certificate', ...(canEdit() ? [''] : [])],
    fetch: async (page) => {
      const r = await api(`${base(s)}?page=${page}`);
      if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not load certificates.');
      return r.data;
    },
    row: (a, no) => `<tr>
      <td class="num">${no}</td>
      <td>${esc(TYPE_LABELS[a.authorisationType] || a.authorisationType)}${a.remarks ? `<div class="co-sub">${esc(a.remarks)}</div>` : ''}</td>
      <td class="nw">${esc(a.certificateNo)}</td>
      <td class="nw">${fmtDate(a.validFrom)}</td>
      <td class="nw">${fmtDate(a.validUntil)}<div class="co-sub">${esc(daysText(a))}</div></td>
      <td><span class="co-badge ${a.status.toLowerCase()}">${STATUS_LABEL[a.status]}</span></td>
      <td>${fileCell(a, esc, canEdit())}</td>
      ${canEdit() ? `<td class="right">${rowMenu(`<button data-edit="${a.id}">Edit</button><button class="co-danger" data-delete="${a.id}">Delete</button>`)}</td>` : ''}
    </tr>`,
    wire: (box, rows, reload) => {
      const find = (id) => rows.find((a) => a.id === Number(id));
      wireFiles(box, { rows, base: base(s), host: () => preview, api, sendForm, reload });
      box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        const row = find(b.dataset.view);
        viewFile(preview, row, row.certificateNo, esc);
      }));
      box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openForm(host, s, find(b.dataset.edit))));
      box.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => remove(host, s, find(b.dataset.delete))));
    }
  });
}

async function remove(host, s, a) {
  if (!confirm(`Delete certificate ${a.certificateNo}? Its file is deleted too. This can't be undone.`)) return;
  const r = await ctx.api(`${base(s)}/${a.id}`, { method: 'DELETE' });
  if (!r.ok) alert((r.data && r.data.error) || 'Could not delete.');
  loadList(host, s);
}

function openForm(host, s, a) {
  const { esc } = ctx;
  const box = host.querySelector('[data-form]');
  const v = (x) => esc(x == null ? '' : x);
  // Both lists may have a form open, so the ids carry the section.
  const id = (name) => `${name}-${s.kind}`;
  const form = openDialog(box, `<form class="form co-form" novalidate>
    <h4>${a ? 'Edit certificate' : s.add}</h4>
    <div class="co-grid">
      <div><label for="${id('cfType')}">Type</label><select id="${id('cfType')}" name="authorisationType" required><option value="">Choose type</option>${Object.entries(TYPE_LABELS)
        .map(([k, l]) => `<option value="${k}"${a && a.authorisationType === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><div class="err" data-err="authorisationType"></div></div>
      <div><label for="${id('cfNo')}">Certificate number</label><input id="${id('cfNo')}" name="certificateNo" maxlength="20" value="${v(a && a.certificateNo)}" required><div class="err" data-err="certificateNo"></div></div>
      <div><label for="${id('cfFrom')}">Valid from</label><input id="${id('cfFrom')}" name="validFrom" type="date" value="${v(a && a.validFrom)}" required><div class="err" data-err="validFrom"></div></div>
      <div><label for="${id('cfUntil')}">Valid until</label><input id="${id('cfUntil')}" name="validUntil" type="date" value="${v(a && a.validUntil)}" required><div class="err" data-err="validUntil"></div></div>
      <div class="co-span"><label for="${id('cfFile')}">Certificate (PDF, JPG or PNG, up to 2 MB)${a && a.fileName ? ` · current: ${esc(a.fileName)}` : ''}</label><input id="${id('cfFile')}" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="err" data-err="file"></div></div>
      <div class="co-span"><label for="${id('cfRemarks')}">Remarks</label><input id="${id('cfRemarks')}" name="remarks" maxlength="500" value="${v(a && a.remarks)}"><div class="err" data-err="remarks"></div></div>
    </div>
    <div class="err" data-err="_"></div>
    <div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save>Save</button></div>
  </form>`);
  form.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
  form.querySelector('[name=authorisationType]').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
    const file = form.querySelector('[name=file]').files[0];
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
      const r = await sendForm(base(s) + (a ? `/${a.id}` : ''), a ? 'PUT' : 'POST', fd);
      if (r.ok) {
        box.innerHTML = '';
        loadList(host, s);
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
