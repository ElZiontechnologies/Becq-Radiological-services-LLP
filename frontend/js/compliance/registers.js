// Generic list + form for /api/compliance/registers/{key}. No inline styles (CSP).

const MOD = ['FIXED_RADIOGRAPHY', 'MOBILE_PORTABLE_RADIOGRAPHY', 'C_ARM', 'CATH_LAB', 'MAMMOGRAPHY', 'IOPA', 'OPG', 'CBCT', 'BMD'];

export const NABL_REGISTERS = [
  { key: 'nabl-scope', title: 'Scope (CO-07)', fields: [['modality', 'Modality', 'choice', MOD, true], ['parameter', 'Parameter', 'text', 150, true], ['rangeText', 'Range', 'text', 150], ['method', 'Method', 'text', 200], ['remarks', 'Remarks', 'text', 500]] },
  { key: 'signatories', title: 'Signatories (CO-09)', fields: [['name', 'Name', 'text', 120, true], ['qualification', 'Qualification', 'text', 120], ['designation', 'Designation', 'text', 120], ['modalities', 'Modalities', 'choices', MOD, true], ['validFrom', 'Valid from', 'date', 0, true], ['remarks', 'Remarks', 'text', 500]] },
  { key: 'pt-ilc', title: 'PT / ILC (CO-10)', badge: 'result', fields: [['scheme', 'Scheme', 'text', 150, true], ['roundNo', 'Round', 'text', 60], ['modality', 'Modality', 'choice', MOD], ['parameter', 'Parameter', 'text', 150, true], ['participatedOn', 'Date', 'date', 0, true], ['zScore', 'z-score', 'number', 0, true], ['actionTaken', 'Action taken (needed if |z| > 2)', 'text', 1000], ['remarks', 'Remarks', 'text', 500]] },
  { key: 'uncertainty', title: 'Uncertainty (CO-11)', fields: [['modality', 'Modality', 'choice', MOD], ['parameter', 'Parameter', 'text', 150, true], ['valueText', 'Value', 'text', 60, true], ['unit', 'Unit', 'text', 30], ['coverageK', 'Coverage k', 'number'], ['evaluatedOn', 'Evaluated on', 'date', 0, true], ['remarks', 'Remarks', 'text', 500]] },
  { key: 'audits', title: 'Audits (CO-12)', fields: [['auditType', 'Type', 'choice', ['INTERNAL', 'NABL', 'MANAGEMENT_REVIEW'], true], ['auditDate', 'Date', 'date', 0, true], ['auditor', 'Auditor', 'text', 150, true], ['scopeText', 'Scope', 'text', 500], ['remarks', 'Remarks', 'text', 500]] },
  { key: 'nonconformities', title: 'NC / CAPA (CO-12)', badge: 'status', fields: [['auditId', 'Audit id', 'number'], ['clause', 'Clause', 'text', 30], ['description', 'Description', 'text', 1000, true], ['severity', 'Severity', 'choice', ['MAJOR', 'MINOR', 'OBSERVATION'], true], ['raisedOn', 'Raised on', 'date', 0, true], ['rootCause', 'Root cause', 'text', 1000], ['correctiveAction', 'Corrective action', 'text', 1000], ['responsible', 'Responsible', 'text', 120], ['targetDate', 'Target date', 'date'], ['status', 'Status', 'choice', ['OPEN', 'CLOSED'], true], ['closedOn', 'Closed on', 'date']] },
  { key: 'documents', title: 'Documents (CO-13)', badge: 'status', fields: [['docNo', 'Doc no', 'text', 40, true], ['title', 'Title', 'text', 200, true], ['version', 'Version', 'text', 20, true], ['issuedOn', 'Issued on', 'date', 0, true], ['reviewDue', 'Review due', 'date', 0, true], ['remarks', 'Remarks', 'text', 500]] }
];

const BADGE = { VALID: 'valid', EXPIRING: 'expiring', EXPIRED: 'expired', SATISFACTORY: 'valid', QUESTIONABLE: 'expiring', UNSATISFACTORY: 'expired', OPEN: 'expiring', CLOSED: 'valid' };
const fmt = (v, type) => (v == null ? '' : type === 'date' ? v.split('-').reverse().join('.') : Array.isArray(v) ? v.join(', ') : String(v));

export function renderRegister(box, reg, ctx, sendForm, canEdit) {
  const { esc, api } = ctx;
  let all = false;
  box.innerHTML = `<section class="co-card"><div class="co-card-head"><h3>${esc(reg.title)}</h3><div class="co-actions">
    <label class="co-check"><input type="checkbox" data-all> Show inactive</label>${canEdit ? '<button class="btn pri sm" data-add>Add</button>' : ''}</div></div>
    <div data-form></div><div data-list class="co-loading">Loading…</div></section>`;
  const list = box.querySelector('[data-list]');
  const formBox = box.querySelector('[data-form]');
  box.querySelector('[data-all]').addEventListener('change', (e) => { all = e.target.checked; load(); });
  if (canEdit) box.querySelector('[data-add]').addEventListener('click', () => open(null));
  const cols = reg.fields.slice(0, 5);

  async function load() {
    const r = await api(`/api/compliance/registers/${reg.key}${all ? '?all=true' : ''}`);
    if (!r.ok) { list.className = 'co-error'; list.textContent = (r.data && r.data.error) || 'Could not load.'; return; }
    list.className = '';
    if (!r.data.length) { list.innerHTML = '<div class="co-empty">Nothing added yet.</div>'; return; }
    list.innerHTML = '<div class="co-table-wrap"><table class="co-table"><thead><tr>' + cols.map((f) => `<th>${esc(f[1])}</th>`).join('') +
      (reg.badge ? '<th>Status</th>' : '') + '<th>File</th>' + (canEdit ? '<th></th>' : '') + '</tr></thead><tbody>' +
      r.data.map((row) => `<tr class="${row.active ? '' : 'co-inactive'}">` + cols.map((f) => `<td>${esc(fmt(row[f[0]], f[2]))}</td>`).join('') +
        (reg.badge ? `<td><span class="co-badge ${BADGE[row[reg.badge]] || 'off'}">${esc(row[reg.badge])}${row.overdue ? ' · overdue' : ''}</span></td>` : '') +
        `<td>${row.fileId ? `<a class="co-link" href="/api/files/${row.fileId}">${esc(row.fileName)}</a>` : ''}</td>` +
        (canEdit ? `<td class="co-row-actions">${row.active ? `<button class="btn ghost sm" data-edit="${row.id}">Edit</button><button class="btn ghost sm" data-off="${row.id}">Deactivate</button>` : `<button class="btn ghost sm" data-on="${row.id}">Reactivate</button>`}</td>` : '') + '</tr>').join('') +
      '</tbody></table></div>';
    list.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => open(r.data.find((x) => x.id === Number(b.dataset.edit)))));
    list.querySelectorAll('[data-off],[data-on]').forEach((b) => b.addEventListener('click', async () => {
      const on = 'on' in b.dataset;
      await api(`/api/compliance/registers/${reg.key}/${b.dataset.on || b.dataset.off}/${on ? 'reactivate' : 'deactivate'}`, { method: 'POST' });
      load();
    }));
  }

  function input([name, , type, opt, req], v) {
    const val = v == null ? '' : v;
    if (type === 'choice') return `<select name="${name}">${req ? '' : '<option value=""></option>'}${opt.map((o) => `<option${o === val ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
    if (type === 'choices') return `<div class="co-choices">${opt.map((o) => `<label class="co-check"><input type="checkbox" data-multi="${name}" value="${o}"${(val || []).includes(o) ? ' checked' : ''}>${o}</label>`).join('')}</div>`;
    return `<input name="${name}" type="${type === 'number' ? 'text' : type}" ${type === 'text' ? `maxlength="${opt}"` : ''} value="${esc(val)}">`;
  }

  function open(row) {
    formBox.innerHTML = `<form class="form co-form" novalidate><h4>${row ? 'Edit' : 'Add'}</h4><div class="co-grid">` +
      reg.fields.map((f) => `<div${f[2] === 'choices' ? ' class="co-span"' : ''}><label>${esc(f[1])}${f[4] ? ' *' : ''}</label>${input(f, row && row[f[0]])}<div class="err" data-err="${f[0]}"></div></div>`).join('') +
      `<div class="co-span"><label>File (PDF, JPG, PNG, max 10 MB)</label><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png"><div class="err" data-err="file"></div></div></div>
      <div class="err" data-err="_"></div><div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm">Save</button></div></form>`;
    const form = formBox.querySelector('form');
    form.querySelector('[data-cancel]').addEventListener('click', () => { formBox.innerHTML = ''; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
      const fd = new FormData(form);
      reg.fields.filter((f) => f[2] === 'choices').forEach(([n]) => {
        fd.set(n, [...form.querySelectorAll(`[data-multi="${n}"]:checked`)].map((c) => c.value).join(','));
      });
      if (!form.querySelector('[name=file]').files[0]) fd.delete('file');
      const r = await sendForm(`/api/compliance/registers/${reg.key}${row ? '/' + row.id : ''}`, row ? 'PUT' : 'POST', fd);
      if (r.ok) { formBox.innerHTML = ''; load(); return; }
      (form.querySelector(`[data-err="${r.data && r.data.field}"]`) || form.querySelector('[data-err="_"]')).textContent = (r.data && r.data.error) || 'Could not save.';
    });
  }
  load();
}

export async function renderUlr(box, ctx, canEdit) {
  const { esc, api } = ctx;
  const r = await api('/api/compliance/nabl/ulr');
  if (!r.ok) { box.innerHTML = '<div class="co-error">Could not load ULRs.</div>'; return; }
  box.innerHTML = `<section class="co-card"><div class="co-card-head"><div><h3>ULR register (CO-08)</h3><p class="co-sub">Issued by the system only. Never reused or deleted.</p></div>
    ${canEdit ? '<div class="co-actions"><select data-loc><option value="0">0 · Lab</option><option value="1">1 · Site</option></select><button class="btn pri sm" data-issue>Issue ULR</button></div>' : ''}</div>
    ${r.data.items.length ? '<div class="co-table-wrap"><table class="co-table"><thead><tr><th>ULR</th><th>Issued on</th><th>By</th><th>Status</th><th></th></tr></thead><tbody>' +
      r.data.items.map((u) => `<tr><td class="co-mono">${esc(u.ulr)}</td><td>${fmt(u.issuedOn, 'date')}</td><td>${esc(u.issuedBy)}</td><td><span class="co-badge ${u.status === 'ISSUED' ? 'valid' : 'off'}">${u.status}</span>${u.cancelReason ? `<div class="co-sub">${esc(u.cancelReason)}</div>` : ''}</td><td>${canEdit && u.status === 'ISSUED' ? `<button class="btn ghost sm" data-cancel="${u.id}">Cancel</button>` : ''}</td></tr>`).join('') +
      '</tbody></table></div>' : '<div class="co-empty">No ULRs issued this year.</div>'}</section>`;
  const again = () => renderUlr(box, ctx, canEdit);
  const issue = box.querySelector('[data-issue]');
  if (issue) issue.addEventListener('click', async () => {
    if (!confirm('Issue the next ULR number? It can be cancelled but never reused.')) return;
    const x = await api('/api/compliance/nabl/ulr', { method: 'POST', body: { location: box.querySelector('[data-loc]').value } });
    if (!x.ok) alert((x.data && x.data.error) || 'Could not issue.');
    again();
  });
  box.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
    const reason = prompt('Why is this ULR cancelled?');
    if (!reason) return;
    const x = await api(`/api/compliance/nabl/ulr/${b.dataset.cancel}/cancel`, { method: 'POST', body: { reason } });
    if (!x.ok) alert((x.data && x.data.error) || 'Could not cancel.');
    again();
  }));
}
