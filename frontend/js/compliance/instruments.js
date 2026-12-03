// Testing equipments. No inline styles (CSP).

import { rowMenu } from './menu.js';
import { MAX_FILE_BYTES, TOO_LARGE, fileCell, openDialog, paginate } from './ui.js';

const BASE = '/api/compliance/instruments';
const LABEL = { VALID: 'Valid', EXPIRING: 'Due soon', EXPIRED: 'Expired' };

/** h = { ctx, sendForm, canEdit, fmtDate, daysText, showFile } from index.js */
export function renderInstruments(body, h) {
  const { esc, api } = h.ctx;
  let all = false;
  let page = 1;
  body.innerHTML = `<section class="co-card"><div class="co-card-head"><h3>Testing equipments</h3>
    <div class="co-actions"><label class="co-check"><input type="checkbox" data-all> Show inactive</label>
    ${h.canEdit ? '<button class="btn pri sm" data-add>Add equipment</button>' : ''}</div></div>
    <div data-form></div><div data-list class="co-loading">Loading…</div><div data-preview></div></section>`;
  const list = body.querySelector('[data-list]');
  const formBox = body.querySelector('[data-form]');
  const preview = body.querySelector('[data-preview]');
  body.querySelector('[data-all]').addEventListener('change', (e) => { all = e.target.checked; page = 1; load(); });
  if (h.canEdit) body.querySelector('[data-add]').addEventListener('click', () => instrumentForm(null));

  const badge = (i) => (!i.active ? '<span class="co-badge off">Inactive</span>' : `<span class="co-badge ${i.status.toLowerCase()}">${LABEL[i.status]}</span>`);
  const file = (x) => fileCell(x, x.id, esc);
  const table = (heads, rows, none) => (rows.length
    ? `<div class="co-table-wrap"><table class="co-table"><thead><tr>${heads.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
    : `<div class="co-empty">${none}</div>`);

  async function load() {
    const r = await api(BASE + (all ? '?all=true' : ''));
    if (!r.ok) { list.className = 'co-error'; list.textContent = (r.data && r.data.error) || 'Could not load instruments.'; return; }
    list.className = '';
    const view = paginate(r.data, page);
    page = view.page;
    list.innerHTML =
      table(['Instrument', 'Make', 'Serial no.', 'Valid until', 'Status', 'Certificate', ''], view.shown.map((i) => `<tr class="${i.active ? '' : 'co-inactive'}">
        <td>${esc(i.name)}<div class="co-sub">${esc(i.instrumentType)}</div></td><td>${esc(i.make)}</td><td class="co-mono">${esc(i.serialNo)}</td>
        <td class="co-fit">${i.validUntil ? `${h.fmtDate(i.validUntil)}<div class="co-sub">${h.daysText(i)}</div>` : '–'}</td><td class="co-fit">${badge(i)}</td><td>${file(i)}</td>
        <td class="co-row-actions">${h.canEdit ? rowMenu(i.active
          ? `<button data-edit="${i.id}">Edit</button><button data-off="${i.id}">Deactivate</button>`
          : `<button data-on="${i.id}">Reactivate</button>`) : ''}</td></tr>`), 'No equipment yet.') + view.bar;
    list.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.page); preview.innerHTML = ''; load(); }));
    list.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      const x = r.data.find((i) => i.id === Number(b.dataset.view));
      h.showFile(preview, { fileId: x.fileId, fileName: x.fileName, certificateNo: x.serialNo });
    }));
    list.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => instrumentForm(r.data.find((i) => i.id === Number(b.dataset.edit)))));
    list.querySelectorAll('[data-off],[data-on]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.off && !confirm('Deactivate this equipment?')) return;
      const x = await api(`${BASE}/${b.dataset.off || b.dataset.on}/${b.dataset.off ? 'deactivate' : 'reactivate'}`, { method: 'POST' });
      if (!x.ok) alert((x.data && x.data.error) || 'Could not save.');
      preview.innerHTML = '';
      load();
    }));
  }

  /** fields: [name, label, type, required, value] */
  function form(box, title, fields, path, method, done) {
    const f = openDialog(box, `<form class="form co-form" novalidate><h4>${esc(title)}</h4><div class="co-grid">${fields.map(([n, l, t, req, v]) => `<div><label>${esc(l)}${req ? ' *' : ''}</label>${
      `<input name="${n}" type="${t}" value="${esc(v || '')}"${t === 'file' ? ' accept=".pdf,.jpg,.jpeg,.png"' : ''}>`}<div class="err" data-err="${n}"></div></div>`).join('')}</div>
      <div class="err" data-err="_"></div><div class="co-form-actions"><button type="button" class="btn sm" data-cancel>Cancel</button><button class="btn pri sm" data-save>Save</button></div></form>`);
    f.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      f.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
      const fd = new FormData(f);
      const input = f.querySelector('[type=file]');
      if (input && !input.files[0]) fd.delete('file');
      if (input && input.files[0] && input.files[0].size > MAX_FILE_BYTES) {
        f.querySelector(`[data-err="${input.name}"]`).textContent = TOO_LARGE;
        return;
      }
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
    f.querySelector('input').focus();
  }

  function instrumentForm(i) {
    const v = i || {};
    form(formBox, i ? 'Edit equipment' : 'Add equipment', [
      ['name', 'Name', 'text', true, v.name], ['instrumentType', 'Type', 'text', true, v.instrumentType], ['make', 'Make', 'text', true, v.make],
      ['model', 'Model', 'text', false, v.model], ['serialNo', 'Serial number', 'text', true, v.serialNo], ['rangeText', 'Range', 'text', false, v.rangeText],
      ['validUntil', 'Valid until', 'date', true, v.validUntil], ['file', `Certificate (PDF, JPG, PNG, up to 2 MB)${v.fileName ? ` · current: ${v.fileName}` : ''}`, 'file', false],
      ['remarks', 'Remarks', 'text', false, v.remarks]
    ], BASE + (i ? `/${i.id}` : ''), i ? 'PUT' : 'POST', () => { preview.innerHTML = ''; load(); });
  }

  load();
}
