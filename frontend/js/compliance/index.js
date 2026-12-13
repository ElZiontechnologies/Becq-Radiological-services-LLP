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

const EDIT_ROLES = ['ADMIN', 'QUALITY_MANAGER'];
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
    `<div class="filters">${searchBox('Search certificate / ULR number, hospital, SRF, serial, type or remarks', search)}</div>` +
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
    heads: ['S.No', 'Type', 'Certificate / ULR no.', 'Valid from', 'Valid until', 'Status', 'AERB certificate', 'SRF form', 'Test report', ...(canEdit() ? ['Actions'] : [])],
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
      <td>${esc(TYPE_LABELS[a.authorisationType] || a.authorisationType)}${a.ulrNo ? `<div class="co-sub">${esc([a.clientName, a.machine].filter(Boolean).join(' · '))}</div>` : ''}${a.remarks ? `<div class="co-sub">${esc(a.remarks)}</div>` : ''}</td>
      <td class="nw">${esc(a.certificateNo)}${a.ulrNo ? `<div class="co-sub">ULR${a.srfNo ? ` · SRF ${esc(a.srfNo)}` : ''}</div>` : ''}</td>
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

/**
 * Add: hospital, then a type its machines have, then one machine of that type; the machine's SRF number and its open
 * ULRs (most recent first) are fetched, and the certificate is filed against the ULR chosen. The ULR becomes the
 * certificate number. Edit of such a certificate shows those as fixed. A certificate saved before (no machine) keeps
 * the old form.
 */
function openForm(body, a) {
  if (!a || a.ulrNo) return openMachineForm(body, a);
  return openLegacyForm(body, a);
}

const PICK = `${BASE}/picker`;
const machineName = (m) => [[m.make, m.model].filter(Boolean).join(' '), `S/N ${m.serialNo}`].filter(Boolean).join(' · ');

function openMachineForm(body, a) {
  const { esc, api } = ctx;
  const box = body.querySelector('#coForm');
  const v = (x) => esc(x == null ? '' : x);
  const fixed = a ? `<div class="co-span co-fixed">
      <div><span>Hospital</span><b>${esc(a.clientName || '–')}</b></div>
      <div><span>Type</span><b>${esc(TYPE_LABELS[a.authorisationType] || a.authorisationType)}</b></div>
      <div><span>Machine</span><b>${esc(a.machine || '–')}</b></div>
      <div><span>SRF number</span><b>${esc(a.srfNo || '–')}</b></div>
      <div><span>ULR number</span><b>${esc(a.ulrNo)}</b></div>
    </div>` : `
      <div class="co-span co-client"><label for="cfClient">Client</label>
        <div class="co-client-pick"><input id="cfClient" autocomplete="off" placeholder="Search hospital name, city or SRF number" role="combobox" aria-expanded="false" aria-controls="cfClientList">
          <div class="co-client-list" id="cfClientList" role="listbox" hidden></div></div>
        <div class="co-client-chosen" hidden></div>
        <input type="hidden" name="clientId"><div class="err" data-err="clientId"></div></div>
      <div class="co-span"><label for="cfType">Type</label><select id="cfType" name="authorisationType" disabled><option value="">Choose the client first</option></select><div class="err" data-err="authorisationType"></div></div>
      <div class="co-span co-machines-box" hidden><label>Machines</label><div class="co-machines" role="radiogroup" aria-label="Machines"></div><div class="err" data-err="equipmentId"></div></div>
      <div class="co-span co-ulr-box" hidden></div>`;
  const form = openDialog(box, `<form class="form co-form co-form-wide" novalidate>
    <h3>${a ? 'Edit certificate' : 'Add certificate'}</h3>
    <div class="co-grid">
      ${fixed}
      <div><label for="cfFrom">Valid from</label><input id="cfFrom" name="validFrom" type="date" value="${v(a && a.validFrom)}" required><div class="err" data-err="validFrom"></div></div>
      <div><label for="cfUntil">Valid until</label><input id="cfUntil" name="validUntil" type="date" value="${v(a && a.validUntil)}" required><div class="err" data-err="validUntil"></div></div>
      ${fileField('cfFile', 'file', 'AERB certificate', a && a.fileName)}
      ${fileField('cfSrf', 'srfFile', 'SRF form', a && a.srfFileName)}
      <div class="co-span"><label for="cfRemarks">Remarks</label><input id="cfRemarks" name="remarks" maxlength="500" value="${v(a && a.remarks)}"><div class="err" data-err="remarks"></div></div>
    </div>
    <div class="err" data-err="_"></div>
    <div class="co-form-actions"><button type="button" class="btn" data-cancel>Close</button><button class="btn pri" data-save${a ? '' : ' disabled'}>Save</button></div>
  </form>`);
  form.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
  wireUploadCards(form);
  const save = form.querySelector('[data-save]');
  const errAt = (name, text) => { const slot = form.querySelector(`[data-err="${name}"]`) || form.querySelector('[data-err="_"]'); slot.textContent = text; };

  if (!a) wirePicker(form, save, errAt);
  else form.querySelector('#cfFrom').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
    if (!a && !form.querySelector('[name=requestItemId]:checked')) { errAt('requestItemId', 'Choose a machine with an open ULR'); return; }
    const fd = new FormData(form);
    const sent = [];
    for (const name of ['file', 'srfFile']) {
      const file = form.querySelector(`[name=${name}]`).files[0];
      if (file && file.size > MAX_FILE_BYTES) { errAt(name, TOO_LARGE); return; }
      if (file) sent.push(name);
      else fd.delete(name);
    }
    save.disabled = true;
    save.textContent = 'Saving…';
    try {
      const r = await sendForm(BASE + (a ? `/${a.id}` : ''), a ? 'PUT' : 'POST', fd);
      if (r.ok) { box.innerHTML = ''; loadList(body); return; }
      const field = r.data && r.data.field === 'file' && sent.length === 1 ? sent[0] : r.data && r.data.field;
      errAt(field, (r.data && r.data.error) || 'Could not save. Try again.');
    } catch (_) {
      errAt('_', "Can't reach the server. Try again.");
    } finally {
      save.disabled = false;
      save.textContent = 'Save';
    }
  });

  /** Hospital search → types of its machines → machines of the type → the chosen machine's SRF and open ULRs. */
  function wirePicker(f, saveBtn, err) {
    const input = f.querySelector('#cfClient');
    const list = f.querySelector('#cfClientList');
    const chosen = f.querySelector('.co-client-chosen');
    const clientId = f.querySelector('[name=clientId]');
    const type = f.querySelector('#cfType');
    const machinesBox = f.querySelector('.co-machines-box');
    const machinesEl = f.querySelector('.co-machines');
    const ulrBox = f.querySelector('.co-ulr-box');
    let machines = [];
    let asked = 0;
    input.focus();

    const reset = (from) => {
      if (from <= 1) { type.innerHTML = '<option value="">Choose the client first</option>'; type.disabled = true; machines = []; }
      if (from <= 2) { machinesEl.innerHTML = ''; machinesBox.hidden = true; }
      ulrBox.innerHTML = '';
      ulrBox.hidden = true;
      saveBtn.disabled = true;
    };

    const search = debounce(async () => {
      const mine = ++asked;
      const r = await api(`${PICK}/clients${query({ q: input.value.trim() })}`);
      if (mine !== asked) return;
      const rows = r.ok ? r.data : [];
      list.innerHTML = rows.length ? rows.map((c) => `<button type="button" role="option" data-client="${c.id}">
          <b>${esc(c.name)}</b><span>${esc([c.city, c.srfNo && `SRF ${c.srfNo}`, `${c.machines} machine${c.machines === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</span></button>`).join('')
        : `<div class="co-sub co-client-none">${r.ok ? 'No hospital with machines matches.' : esc((r.data && r.data.error) || 'Could not search.')}</div>`;
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }, 200);
    input.addEventListener('input', search);
    input.addEventListener('focus', search);
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); e.preventDefault(); list.hidden = true; } });
    f.addEventListener('click', (e) => { if (!e.target.closest('.co-client-pick')) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); } });

    list.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-client]');
      if (!b) return;
      list.hidden = true;
      reset(1);
      err('clientId', '');
      const r = await api(`${PICK}/clients/${b.dataset.client}/machines`);
      if (!r.ok) { err('clientId', (r.data && r.data.error) || 'Could not load the machines.'); return; }
      clientId.value = String(r.data.id);
      machines = r.data.machines;
      input.parentElement.hidden = true;
      chosen.hidden = false;
      chosen.innerHTML = `<div><b>${esc(r.data.name)}</b><span>${esc(r.data.srfNo ? `SRF ${r.data.srfNo}` : 'No SRF number yet')} · ${machines.length} machine${machines.length === 1 ? '' : 's'}</span></div>
        <button type="button" class="btn sm" data-change>Change</button>`;
      // Only the types this hospital has, with how many machines of each.
      const counts = {};
      machines.forEach((m) => { counts[m.modality] = (counts[m.modality] || 0) + 1; });
      const types = Object.keys(TYPE_LABELS).filter((k) => counts[k]);
      type.innerHTML = `<option value="">Choose type</option>${types.map((k) => `<option value="${k}">${esc(TYPE_LABELS[k])} (${counts[k]} machine${counts[k] === 1 ? '' : 's'})</option>`).join('')}`;
      type.disabled = !types.length;
      if (!types.length) err('authorisationType', 'This hospital has no machine in use.');
      if (types.length === 1) { type.value = types[0]; showMachines(); } else type.focus();
    });
    chosen.addEventListener('click', (e) => {
      if (!e.target.closest('[data-change]')) return;
      chosen.hidden = true;
      clientId.value = '';
      input.parentElement.hidden = false;
      input.value = '';
      reset(1);
      input.focus();
    });

    type.addEventListener('change', showMachines);

    function showMachines() {
      reset(2);
      const of = machines.filter((m) => m.modality === type.value);
      if (!of.length) return;
      machinesBox.hidden = false;
      machinesBox.querySelector('label').textContent = `${of.length} ${TYPE_LABELS[type.value]} machine${of.length === 1 ? '' : 's'} at this hospital: choose one`;
      machinesEl.innerHTML = of.map((m) => {
        const open = m.ulrs.find((u) => !u.certified);
        const state = open ? `<span class="co-badge valid">Open ULR ${esc(open.ulrNo)}</span>`
          : m.ulrs.length ? '<span class="co-badge expiring">Certificate already saved</span>' : '<span class="co-badge expired">No open ULR</span>';
        return `<label class="co-machine"><input type="radio" name="equipmentId" value="${m.id}">
          <span class="co-machine-body"><b>${esc(machineName(m))}</b>
          <span class="co-sub">${esc([m.room && `Room ${m.room}`, m.aerbEquipmentId && `AERB ID ${m.aerbEquipmentId}`, m.srfNo && `SRF ${m.srfNo}`].filter(Boolean).join(' · ') || 'No room or AERB ID on record')}</span></span>
          ${state}</label>`;
      }).join('');
      if (of.length === 1) { machinesEl.querySelector('input').checked = true; showUlrs(); }
    }

    machinesEl.addEventListener('change', showUlrs);

    function showUlrs() {
      const picked = machinesEl.querySelector('input:checked');
      if (!picked) return;
      err('equipmentId', '');
      err('requestItemId', '');
      const m = machines.find((x) => x.id === Number(picked.value));
      ulrBox.hidden = false;
      const free = m.ulrs.filter((u) => !u.certified);
      const dates = (u) => [u.testDate && `Tested ${fmtDate(u.testDate)}`, u.nextDueDate ? `open till ${fmtDate(u.nextDueDate)}` : 'next QA not set yet'].filter(Boolean).join(' · ');
      ulrBox.innerHTML = `<div class="co-ulr-head"><div><span>SRF number</span><b>${esc(m.srfNo || '–')}</b></div><div><span>Machine</span><b>${esc(machineName(m))}</b></div></div>
        <label>ULR number (open)</label>
        ${m.ulrs.length ? `<div class="co-ulrs" role="radiogroup" aria-label="ULR">${m.ulrs.map((u, i) => `<label class="co-ulr${u.certified ? ' done' : ''}">
          <input type="radio" name="requestItemId" value="${u.requestItemId}"${u.certified ? ' disabled' : ''}${!u.certified && u === free[0] ? ' checked' : ''}>
          <span><span class="co-ulr-no"><b>${esc(u.ulrNo)}</b>${i === 0 ? '<em>latest</em>' : ''}</span><span class="co-sub">${esc(dates(u))}${u.srfNo && u.srfNo !== m.srfNo ? ` · SRF ${esc(u.srfNo)}` : ''}${u.certified ? ' · a certificate is already saved for it' : ''}</span></span></label>`).join('')}</div>`
          : '<div class="co-ulr-none">This machine has no open ULR: its last ULR has expired or no report has been issued yet. Issue the QA report first.</div>'}
        <div class="err" data-err="requestItemId"></div>`;
      saveBtn.disabled = !free.length;
    }
  }
}

function openLegacyForm(body, a) {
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
