// Testing equipments. No inline styles (CSP).

import { MAX_FILE_BYTES, TOO_LARGE, fileCell, openDialog, viewFile, wireFiles } from './ui.js';
import { growingList } from './list.js';
import { confirmDelete, rowActions, wireRowActions } from '../views/datatable.js';
import { debounce, del, pageHead, query, searchBox, skeleton } from '../core.js';
import { uploadCard, wireUploadCards } from '../upload-card.js';

const BASE = '/api/compliance/instruments';
const LABEL = { VALID: 'Valid', EXPIRING: 'Due soon', EXPIRED: 'Expired' };

/** h = { ctx, sendForm, canEdit, fmtDate, daysText } from index.js */
export function renderInstruments(body, h) {
  const { esc, api } = h.ctx;
  let pages = 1;
  let search = '';
  body.innerHTML = pageHead('NABL', h.canEdit ? '<button class="btn pri" data-add>+ Add equipment</button>' : '') +
    `<div class="filters">${searchBox('Search name, type, make or serial number', search)}</div>` +
    `<div data-form></div><div data-list>${skeleton(5)}</div><div data-preview></div>`;
  const list = body.querySelector('[data-list]');
  const formBox = body.querySelector('[data-form]');
  const preview = body.querySelector('[data-preview]');
  if (h.canEdit) body.querySelector('[data-add]').addEventListener('click', () => instrumentForm(null));
  // The search runs on the server over every record, not only the rows on screen.
  const type = debounce(() => load());
  body.querySelector('[data-search]').addEventListener('input', (e) => { search = e.target.value.trim(); pages = 1; type(); });

  const badge = (i) => `<span class="co-badge ${i.status.toLowerCase()}">${LABEL[i.status]}</span>`;
  const file = (x) => fileCell(x, esc, h.canEdit);

  function load() {
    growingList(list, {
      word: 'equipment', none: search ? 'No equipment matches this search.' : 'No equipment yet.', pages, keep: (n) => { pages = n; },
      heads: ['S.No', 'Instrument', 'Make', 'Serial no.', 'Valid until', 'Status', 'Certificate', ...(h.canEdit ? ['Actions'] : [])],
      fetch: async (page) => {
        const r = await api(`${BASE}${query({ q: search, page })}`);
        if (!r.ok) throw new Error((r.data && r.data.error) || 'Could not load instruments.');
        return r.data;
      },
      row: (i, no) => `<tr>
        <td class="num">${no}</td>
        <td>${esc(i.name)}<div class="co-sub">${esc(i.instrumentType)}</div></td><td>${esc(i.make)}</td><td class="nw">${esc(i.serialNo)}</td>
        <td class="nw">${i.validUntil ? `${h.fmtDate(i.validUntil)}<div class="co-sub">${h.daysText(i)}</div>` : '–'}</td><td>${badge(i)}</td><td>${file(i)}</td>
        ${h.canEdit ? `<td class="act-cell">${rowActions(i.serialNo, i.id, [{ icon: 'edit', label: 'Edit', act: 'edit' }, { icon: 'delete', label: 'Delete' }])}</td>` : ''}</tr>`,
      wire: (box, rows, reload) => {
        const find = (id) => rows.find((i) => i.id === Number(id));
        wireFiles(box, { rows, base: BASE, host: () => preview, api, sendForm: h.sendForm, reload });
        box.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
          const x = find(b.dataset.view);
          viewFile(preview, x, x.serialNo, esc);
        }));
        if (h.canEdit) {
          wireRowActions(box, (id) => {
            const i = find(id);
            confirmDelete({
              title: `Delete ${i.serialNo}`, note: "Its certificate is deleted too. This can't be undone.",
              word: i.serialNo, what: 'equipment', remove: () => del(`${BASE}/${i.id}`), done: reload
            });
          }, (act, id) => instrumentForm(find(id)));
        }
      }
    });
  }

  /** fields: [name, label, type, required, value] */
  function form(box, title, fields, path, method, done) {
    const f = openDialog(box, `<form class="form co-form" novalidate><h3>${esc(title)}</h3><div class="co-grid">${fields.map(([n, l, t, req, v]) => `<div><label>${esc(l)}${req ? ' *' : ''}</label>${
      t === 'file' ? uploadCard({ name: n, accept: '.pdf,.jpg,.jpeg,.png', title: l, hint: 'PDF, JPG or PNG, up to 2 MB', compact: true }) : `<input name="${n}" type="${t}" value="${esc(v || '')}">`}<div class="err" data-err="${n}"></div></div>`).join('')}</div>
      <div class="err" data-err="_"></div><div class="co-form-actions"><button type="button" class="btn" data-cancel>Close</button><button class="btn pri" data-save>Save</button></div></form>`);
    f.querySelector('[data-cancel]').addEventListener('click', () => { box.innerHTML = ''; });
    wireUploadCards(f);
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
        if (r.ok) { box.innerHTML = ''; done(); return; }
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
