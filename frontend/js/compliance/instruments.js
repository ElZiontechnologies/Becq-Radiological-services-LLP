// Instruments and calibration (CO-14 to CO-17). No inline styles (CSP).

const BASE = '/api/compliance/instruments';
const LABEL = { VALID: 'Valid', EXPIRING: 'Due soon', EXPIRED: 'Expired' };

/** h = { ctx, sendForm, canEdit, fmtDate, daysText, showFile } from index.js */
export function renderInstruments(body, h) {
  const { esc, api } = h.ctx;
  let all = false;
  body.innerHTML = `<section class="co-card"><div class="co-card-head"><div><h3>Test instruments</h3>
    <p class="co-sub">A report is valid only if the meter used was calibrated. Alerts start 45 days before a calibration ends.</p></div>
    <div class="co-actions"><label class="co-check"><input type="checkbox" data-all> Show inactive</label>
    ${h.canEdit ? '<button class="btn pri sm" data-add>Add instrument</button>' : ''}</div></div>
    <div data-form></div><div data-list class="co-loading">Loading…</div></section><div data-detail></div>`;
  const list = body.querySelector('[data-list]');
  const formBox = body.querySelector('[data-form]');
  const detailBox = body.querySelector('[data-detail]');
  body.querySelector('[data-all]').addEventListener('change', (e) => { all = e.target.checked; load(); });
  if (h.canEdit) body.querySelector('[data-add]').addEventListener('click', () => instrumentForm(null));

  const badge = (i) => (!i.active ? '<span class="co-badge off">Inactive</span>' : `<span class="co-badge ${i.status.toLowerCase()}">${LABEL[i.status]}</span>`);
  const file = (x) => (x.fileId ? `<a class="co-link" href="/api/files/${x.fileId}">${esc(x.fileName)}</a><div><button class="btn sm" data-view="${x.fileId}">View</button></div>` : '<span class="co-sub">No file</span>');
  const table = (heads, rows, none) => (rows.length
    ? `<div class="co-table-wrap"><table class="co-table"><thead><tr>${heads.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : `<div class="co-empty">${none}</div>`);

  async function load() {
    const r = await api(BASE + (all ? '?all=true' : ''));
    if (!r.ok) { list.className = 'co-error'; list.textContent = (r.data && r.data.error) || 'Could not load instruments.'; return; }
    list.className = '';
    const alerts = r.data.filter((i) => i.active && i.status !== 'VALID');
    list.innerHTML = (alerts.length ? `<div class="co-alert">${alerts.map((i) => `<div><b>${esc(i.name)}</b> (${esc(i.serialNo)}): ${i.validUntil
      ? `calibration ${i.status === 'EXPIRED' ? 'expired' : 'ends'} on ${h.fmtDate(i.validUntil)} (${h.daysText(i)})` : 'no calibration recorded'}</div>`).join('')}</div>` : '') +
      table(['Instrument', 'Make', 'Serial no.', 'Valid until', 'Status', ''], r.data.map((i) => `<tr class="${i.active ? '' : 'co-inactive'}">
        <td>${esc(i.name)}<div class="co-sub">${esc(i.instrumentType)}</div></td><td>${esc(i.make)}</td><td class="co-mono">${esc(i.serialNo)}</td>
        <td>${i.validUntil ? `${h.fmtDate(i.validUntil)}<div class="co-sub">${h.daysText(i)}</div>` : '–'}</td><td>${badge(i)}</td>
        <td class="co-row-actions"><button class="btn sm" data-open="${i.id}">Open</button>${h.canEdit ? (i.active
          ? `<button class="btn ghost sm" data-edit="${i.id}">Edit</button><button class="btn ghost sm" data-off="${i.id}">Deactivate</button>`
          : `<button class="btn ghost sm" data-on="${i.id}">Reactivate</button>`) : ''}</td></tr>`), 'No instruments yet.');
    list.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => open(b.dataset.open)));
    list.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => instrumentForm(r.data.find((i) => i.id === Number(b.dataset.edit)))));
    list.querySelectorAll('[data-off],[data-on]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.off && !confirm('Deactivate this instrument? Its history is kept.')) return;
      const x = await api(`${BASE}/${b.dataset.off || b.dataset.on}/${b.dataset.off ? 'deactivate' : 'reactivate'}`, { method: 'POST' });
      if (!x.ok) alert((x.data && x.data.error) || 'Could not save.');
      detailBox.innerHTML = '';
      load();
    }));
  }

  /** fields: [name, label, type, required, value] */
  function form(box, title, fields, path, method, done) {
    box.innerHTML = `<form class="form co-form" novalidate><h4>${esc(title)}</h4><div class="co-grid">${fields.map(([n, l, t, req, v]) => `<div><label>${esc(l)}${req ? ' *' : ''}</label>${
      t === 'result' ? `<select name="${n}"><option value="PASS">Pass</option><option value="FAIL">Fail</option></select>`
        : `<input name="${n}" type="${t}" value="${esc(v || '')}"${t === 'file' ? ' accept=".pdf,.jpg,.jpeg,.png"' : ''}>`}<div class="err" data-err="${n}"></div></div>`).join('')}</div>
      <div class="err" data-err="_"></div><div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save>Save</button></div></form>`;
    const f = box.querySelector('form');
    f.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      f.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
      const fd = new FormData(f);
      const input = f.querySelector('[type=file]');
      if (input && !input.files[0]) fd.delete('file');
      const save = f.querySelector('[data-save]');
      save.disabled = true;
      try {
        const r = await h.sendForm(path, method, fd);
        if (r.ok) { box.innerHTML = ''; done(r.data); return; }
        (f.querySelector(`[data-err="${r.data && r.data.field}"]`) || f.querySelector('[data-err="_"]')).textContent = (r.data && r.data.error) || 'Could not save.';
      } catch (_) {
        f.querySelector('[data-err="_"]').textContent = "Can't reach the server. Try again.";
      } finally {
        save.disabled = false;
      }
    });
    f.querySelector('input,select').focus();
  }

  function instrumentForm(i) {
    const v = i || {};
    form(formBox, i ? 'Edit instrument' : 'Add instrument', [
      ['name', 'Name', 'text', true, v.name], ['instrumentType', 'Type', 'text', true, v.instrumentType], ['make', 'Make', 'text', true, v.make],
      ['model', 'Model', 'text', false, v.model], ['serialNo', 'Serial number', 'text', true, v.serialNo], ['rangeText', 'Range', 'text', false, v.rangeText],
      ['remarks', 'Remarks', 'text', false, v.remarks]
    ], BASE + (i ? `/${i.id}` : ''), i ? 'PUT' : 'POST', (saved) => { load(); open(saved.id); });
  }

  async function open(id) {
    const r = await api(`${BASE}/${id}`);
    if (!r.ok) { detailBox.innerHTML = '<div class="co-error">Could not open the instrument.</div>'; return; }
    show(r.data);
    detailBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function show({ instrument: i, calibrations, checks, usage }) {
    const edit = h.canEdit && i.active;
    const card = (title, key, button, content) => `<section class="co-card co-gap"><div class="co-card-head"><h3>${title}</h3>${edit && button ? `<button class="btn pri sm" data-new="${key}">${button}</button>` : ''}</div><div data-slot="${key}"></div>${content}</section>`;
    detailBox.innerHTML = `<h3 class="co-gap">${esc(i.name)} · ${esc(i.serialNo)}</h3>` +
      card('Calibrations', 'cal', 'Add calibration', table(['Lab', 'Certificate no.', 'Calibrated on', 'Valid until', 'Certificate', ''], calibrations.map((c) => `<tr class="${c.active ? '' : 'co-inactive'}">
        <td>${esc(c.lab || '–')}</td><td class="co-mono">${esc(c.certificateNo || '–')}</td><td>${h.fmtDate(c.calibratedOn)}</td><td>${h.fmtDate(c.validUntil)}</td><td>${file(c)}</td>
        <td class="co-row-actions">${!c.active ? '<span class="co-sub">Removed</span>' : edit ? `<button class="btn ghost sm" data-remove="${c.id}">Remove</button>` : ''}</td></tr>`), 'No calibration recorded.')) +
      card('Intermediate checks', 'check', 'Add check', table(['Date', 'By', 'Result', 'Remarks', 'File'], checks.map((c) => `<tr><td>${h.fmtDate(c.checkedOn)}</td><td>${esc(c.checkedBy)}</td>
        <td><span class="co-badge ${c.result === 'PASS' ? 'valid' : 'expired'}">${c.result === 'PASS' ? 'Pass' : 'Fail'}</span></td><td>${esc(c.remarks || '')}</td><td>${file(c)}</td></tr>`), 'No intermediate checks yet.')) +
      card('Usage history', 'use', '', table(['Test date', 'Request', 'Client', 'ULR'], usage.map((u) => `<tr><td>${h.fmtDate(u.testDate)}</td><td>${esc(u.requestNo)}</td><td>${esc(u.clientName)}</td><td class="co-mono">${esc(u.ulrNo || '–')}</td></tr>`),
        'No tests yet. QA &amp; Reports will fill this when that module is built.')) + '<div data-preview></div>';

    const after = (d) => { show(d); load(); };
    const add = (key, fn) => { const b = detailBox.querySelector(`[data-new="${key}"]`); if (b) b.addEventListener('click', () => fn(detailBox.querySelector(`[data-slot="${key}"]`))); };
    add('cal', (slot) => form(slot, 'Add calibration', [['lab', 'Calibration lab', 'text', true], ['certificateNo', 'Certificate number', 'text', true],
      ['calibratedOn', 'Calibrated on', 'date', true], ['validUntil', 'Valid until (blank = 2 years)', 'date', false], ['file', 'Certificate (PDF, JPG, PNG)', 'file', false]],
    `${BASE}/${i.id}/calibrations`, 'POST', after));
    add('check', (slot) => form(slot, 'Add intermediate check', [['checkedOn', 'Check date', 'date', true], ['checkedBy', 'Checked by', 'text', true],
      ['result', 'Result', 'result', true], ['remarks', 'Remarks', 'text', false], ['file', 'File (PDF, JPG, PNG)', 'file', false]],
    `${BASE}/${i.id}/checks`, 'POST', after));
    detailBox.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Remove this calibration? It stays in the history but no longer counts.')) return;
      const r = await api(`${BASE}/${i.id}/calibrations/${b.dataset.remove}/deactivate`, { method: 'POST' });
      if (r.ok) after(r.data); else alert((r.data && r.data.error) || 'Could not save.');
    }));
    const files = [...calibrations, ...checks];
    detailBox.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      const x = files.find((f) => f.fileId === Number(b.dataset.view));
      h.showFile(detailBox.querySelector('[data-preview]'), { fileId: x.fileId, fileName: x.fileName, certificateNo: x.certificateNo || i.serialNo });
    }));
  }

  load();
}
