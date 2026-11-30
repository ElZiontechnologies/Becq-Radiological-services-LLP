import { NABL_REGISTERS, renderRegister, renderUlr } from './registers.js';

// Compliance module (Module 10). Rendered into #view by app.js when the route is #compliance.
// No inline styles: the Content Security Policy only allows the app's own stylesheets.

const TABS = [
  ['home', 'Home'], ['aerb', 'AERB'], ['nabl', 'NABL'], ['nabh', 'NABH'], ['instruments', 'Instruments']
];
const EDIT_ROLES = ['ADMIN'];
const STATUS_LABEL = { VALID: 'Valid', EXPIRING: 'Expiring soon', EXPIRED: 'Expired' };

let ctx = null;       // { api, esc, csrfToken, me }
let tab = 'aerb';
let showInactive = false;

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

/** multipart/form-data with the CSRF header; api() in app.js only sends JSON. */
async function sendForm(path, method, formData) {
  const res = await fetch(path, {
    method,
    body: formData,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'X-XSRF-TOKEN': await ctx.csrfToken() }
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty */ }
  return { ok: res.ok, status: res.status, data };
}

export function renderCompliance(view, context) {
  ctx = context;
  const { esc } = ctx;
  view.innerHTML =
    '<div class="ph"><h2>Compliance</h2></div>' +
    '<div class="co-tabs" role="tablist">' +
    TABS.map(([k, l]) => `<button class="co-tab${k === tab ? ' on' : ''}" role="tab" data-tab="${k}">${esc(l)}</button>`).join('') +
    '</div><div id="coBody" class="co-body"></div>';
  view.querySelectorAll('.co-tab').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    renderCompliance(view, ctx);
  }));
  const body = view.querySelector('#coBody');
  if (tab === 'aerb') renderAerb(body);
  else if (tab === 'nabl') renderNabl(body);
  else body.innerHTML = `<div class="co-empty">${esc(TABS.find((t) => t[0] === tab)[1])} is coming next.</div>`;
}

/* ---------------- AERB ---------------- */

async function renderAerb(body) {
  const { esc } = ctx;
  body.innerHTML =
    '<section class="co-card">' +
    '<div class="co-card-head"><div><h3>BECQ AERB authorisations</h3>' +
    '<p class="co-sub">BECQ\'s own authorisation as a QA service agency. Alerts start 60 days before expiry.</p></div>' +
    '<div class="co-actions">' +
    `<label class="co-check"><input type="checkbox" id="coInactive"${showInactive ? ' checked' : ''}> Show inactive</label>` +
    (canEdit() ? '<button class="btn pri sm" id="coAdd">Add authorisation</button>' : '') +
    '</div></div><div id="coForm"></div><div id="coList" class="co-loading">Loading…</div></section>';

  body.querySelector('#coInactive').addEventListener('change', (e) => { showInactive = e.target.checked; loadList(body); });
  if (canEdit()) body.querySelector('#coAdd').addEventListener('click', () => openForm(body, null));
  loadList(body);
}

async function loadList(body) {
  const { esc, api } = ctx;
  const box = body.querySelector('#coList');
  const r = await api('/api/compliance/aerb/authorisations' + (showInactive ? '?all=true' : ''));
  if (!r.ok) {
    box.className = 'co-error';
    box.textContent = (r.data && r.data.error) || 'Could not load authorisations.';
    return;
  }
  const rows = r.data;
  box.className = '';
  if (!rows.length) {
    box.innerHTML = '<div class="co-empty">No authorisations yet.' + (canEdit() ? ' Add BECQ\'s AERB authorisation to start tracking its expiry.' : '') + '</div>';
    return;
  }
  const alerts = rows.filter((a) => a.active && a.status !== 'VALID');
  box.innerHTML =
    (alerts.length
      ? `<div class="co-alert">${alerts.map((a) => `<div><b>${esc(a.authorisationNo)}</b> ${a.status === 'EXPIRED' ? 'expired' : 'expires'} on ${fmtDate(a.validUntil)} (${esc(daysText(a))}). Renew with AERB.</div>`).join('')}</div>`
      : '') +
    '<div class="co-table-wrap"><table class="co-table"><thead><tr>' +
    '<th>Type</th><th>Number</th><th>Valid from</th><th>Valid until</th><th>Status</th><th>Certificate</th>' +
    (canEdit() ? '<th></th>' : '') + '</tr></thead><tbody>' +
    rows.map((a) => `<tr class="${a.active ? '' : 'co-inactive'}">
      <td>${esc(a.authorisationType)}${a.remarks ? `<div class="co-sub">${esc(a.remarks)}</div>` : ''}</td>
      <td class="co-mono">${esc(a.authorisationNo)}</td>
      <td>${fmtDate(a.validFrom)}</td>
      <td>${fmtDate(a.validUntil)}<div class="co-sub">${esc(daysText(a))}</div></td>
      <td>${a.active ? `<span class="co-badge ${a.status.toLowerCase()}">${STATUS_LABEL[a.status]}</span>` : '<span class="co-badge off">Inactive</span>'}</td>
      <td>${a.fileId ? `<a class="co-link" href="/api/files/${a.fileId}">${esc(a.fileName || 'Download')}</a>` : '<span class="co-sub">No file</span>'}</td>
      ${canEdit() ? `<td class="co-row-actions">${a.active
        ? `<button class="btn ghost sm" data-edit="${a.id}">Edit</button><button class="btn ghost sm" data-off="${a.id}">Deactivate</button>`
        : `<button class="btn ghost sm" data-on="${a.id}">Reactivate</button>`}</td>` : ''}
    </tr>`).join('') +
    '</tbody></table></div>';

  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () =>
    openForm(body, rows.find((a) => a.id === Number(b.dataset.edit)))));
  box.querySelectorAll('[data-off]').forEach((b) => b.addEventListener('click', () => setActive(body, b.dataset.off, false)));
  box.querySelectorAll('[data-on]').forEach((b) => b.addEventListener('click', () => setActive(body, b.dataset.on, true)));
}

async function setActive(body, id, active) {
  if (!active && !confirm('Deactivate this authorisation? It stays in the history and can be reactivated.')) return;
  const r = await ctx.api(`/api/compliance/aerb/authorisations/${id}/${active ? 'reactivate' : 'deactivate'}`, { method: 'POST' });
  if (!r.ok) alert((r.data && r.data.error) || 'Could not save.');
  loadList(body);
}

function openForm(body, a) {
  const { esc } = ctx;
  const box = body.querySelector('#coForm');
  const v = (x) => esc(x == null ? '' : x);
  box.innerHTML = `<form class="form co-form" novalidate>
    <h4>${a ? 'Edit authorisation' : 'Add authorisation'}</h4>
    <div class="co-grid">
      <div><label for="cfType">Authorisation type</label><input id="cfType" name="authorisationType" maxlength="100" placeholder="QA Service Agency" value="${v(a && a.authorisationType)}" required><div class="err" data-err="authorisationType"></div></div>
      <div><label for="cfNo">Authorisation number</label><input id="cfNo" name="authorisationNo" maxlength="60" value="${v(a && a.authorisationNo)}" required><div class="err" data-err="authorisationNo"></div></div>
      <div><label for="cfFrom">Valid from</label><input id="cfFrom" name="validFrom" type="date" value="${v(a && a.validFrom)}" required><div class="err" data-err="validFrom"></div></div>
      <div><label for="cfUntil">Valid until</label><input id="cfUntil" name="validUntil" type="date" value="${v(a && a.validUntil)}" required><div class="err" data-err="validUntil"></div></div>
      <div class="co-span"><label for="cfFile">Certificate (PDF, JPG or PNG, up to 10 MB)${a && a.fileName ? ` · current: ${esc(a.fileName)}` : ''}</label><input id="cfFile" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"><div class="err" data-err="file"></div></div>
      <div class="co-span"><label for="cfRemarks">Remarks</label><input id="cfRemarks" name="remarks" maxlength="500" value="${v(a && a.remarks)}"><div class="err" data-err="remarks"></div></div>
    </div>
    <div class="err" data-err="_"></div>
    <div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save>Save</button></div>
  </form>`;
  const form = box.querySelector('form');
  form.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
  form.querySelector('#cfType').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
    const file = form.querySelector('#cfFile').files[0];
    if (file && file.size > 10 * 1024 * 1024) {
      form.querySelector('[data-err="file"]').textContent = 'The file is larger than 10 MB.';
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

/* ---------------- NABL ---------------- */
let nablPart = 'ulr';

function renderNabl(body) {
  const { esc } = ctx;
  const parts = [['ulr', 'ULR register (CO-08)'], ...NABL_REGISTERS.map((r) => [r.key, r.title])];
  body.innerHTML = '<div class="co-sublinks">' + parts.map(([k, l]) => `<button class="btn sm${k === nablPart ? ' pri' : ''}" data-part="${k}">${esc(l)}</button>`).join('') + '</div><div data-part-body></div>';
  body.querySelectorAll('[data-part]').forEach((b) => b.addEventListener('click', () => { nablPart = b.dataset.part; renderNabl(body); }));
  const box = body.querySelector('[data-part-body]');
  if (nablPart === 'ulr') renderUlr(box, ctx, canEdit());
  else renderRegister(box, NABL_REGISTERS.find((r) => r.key === nablPart), ctx, sendForm, canEdit());
}
