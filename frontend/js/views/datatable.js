/*
 * What the list tables share: Sort and Export menus, columns that can be dragged wider, and editing a cell in place.
 * Sorting runs in the database over the whole list, export fetches every page, and an edit saves through the same
 * API and checks as the full form, then reloads the list, so what is shown is always what is saved.
 */
import { $, $$, esc, get, put, query, toast } from '../core.js';

const SVG = (path) => `<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const SORT_ICON = SVG('<path d="M3 6 6 3l3 3M6 3v10M13 10l-3 3-3-3M10 13V3"/>');
const DOWNLOAD_ICON = SVG('<path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10"/>');
const CHEVRON = SVG('<path d="m4 6 4 4 4-4"/>');
const PEN = SVG('<path d="M11 2.5 13.5 5 6 12.5 3 13l.5-3z"/><path d="m9.5 4 2.5 2.5"/>');

/* ---------- Sort and Export menus ---------- */

const closeMenus = (root = document) => $$('.dt-pop', root).forEach((pop) => {
  pop.hidden = true;
  pop.previousElementSibling.setAttribute('aria-expanded', 'false');
});
// One listener for every list: a click outside an open menu closes it.
document.addEventListener('click', (e) => { if (!e.target.closest('.dt-menu')) closeMenus(); });

/** The menus, for the end of a list's filter row. `sorts` maps a sort key to its label. */
export const listTools = (sorts, canExport) => `<div class="dt-tools">
  <div class="dt-menu"><button type="button" class="btn sm" data-menu aria-haspopup="menu" aria-expanded="false">${SORT_ICON}Sort<span class="dt-count" data-sort-count hidden>1</span>${CHEVRON}</button>
    <div class="dt-pop" role="menu" hidden>${Object.entries(sorts).map(([key, label]) => `<button type="button" role="menuitemradio" aria-checked="false" data-sort="${key}">${esc(label)}<small></small></button>`).join('')}
      <button type="button" role="menuitem" class="dt-reset" data-sort="">Default order</button></div></div>
  ${canExport ? `<div class="dt-menu"><button type="button" class="btn sm" data-menu aria-haspopup="menu" aria-expanded="false">${DOWNLOAD_ICON}Export${CHEVRON}</button>
    <div class="dt-pop narrow" role="menu" hidden><button type="button" role="menuitem" data-export="csv">CSV</button><button type="button" role="menuitem" data-export="json">JSON</button></div></div>` : ''}
</div>`;

/**
 * Opens and closes the menus, keeps state.sort ("key" or "-key") and reloads the list when it changes.
 * `exportAs(kind)` writes the file.
 */
export function wireListTools(box, { state, refresh, exportAs }) {
  const close = () => closeMenus(box);
  $$('[data-menu]', box).forEach((button) => button.addEventListener('click', () => {
    const pop = button.nextElementSibling;
    const opening = pop.hidden;
    close();
    pop.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
    if (opening) $('button', pop).focus();
  }));
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  const marks = () => {
    const key = (state.sort || '').replace(/^-/, '');
    const down = (state.sort || '').startsWith('-');
    $$('[data-sort]', box).forEach((b) => {
      const on = !!key && b.dataset.sort === key;
      b.setAttribute('aria-checked', String(on));
      b.classList.toggle('on', on);
      const small = $('small', b);
      if (small) small.textContent = on ? (down ? '↓ high to low' : '↑ low to high') : '';
    });
    const count = $('[data-sort-count]', box);
    if (count) count.hidden = !key;
  };
  $$('[data-sort]', box).forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.sort;
    // The same key again turns the order round.
    state.sort = !key ? '' : state.sort === key ? '-' + key : key;
    if ('page' in state) state.page = 1;
    close();
    marks();
    refresh();
  }));
  $$('[data-export]', box).forEach((b) => b.addEventListener('click', async () => {
    close();
    try { await exportAs(b.dataset.export); } catch (error) { toast(error.message, 'bad'); }
  }));
  marks();
}

/** Every row of a list, page by page, with the filters and order on screen. */
export async function fetchAll(url, state) {
  const rows = [];
  for (let page = 1; ; page++) {
    const r = await get(url + query({ ...state, page }));
    rows.push(...r.items);
    if (!r.items.length || rows.length >= r.total) return rows;
  }
}

/** A cell Excel shows as text: quoted, and never run as a formula (a phone number such as +91 … stays as it is). */
const csvCell = (value) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (text && '=+-@\t\r'.includes(text[0]) && !/^\+[0-9][0-9 -]*$/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
};

/** Saves rows as CSV (columns: [label, value(row)]) or as the API's own JSON. */
export function download(name, kind, columns, rows) {
  const text = kind === 'json'
    ? JSON.stringify(rows, null, 2)
    : '﻿' + [columns.map(([label]) => csvCell(label)).join(','), ...rows.map((row) => columns.map(([, value]) => csvCell(value(row))).join(','))].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv;charset=utf-8' }));
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.${kind}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ---------- Columns that can be resized ---------- */

/**
 * A grip on each header's right edge; drag it to make the column wider or narrower, double-click it to go back to
 * the automatic widths. Widths are kept per list in this browser. Phones show cards, so nothing changes there.
 */
export function resizableColumns(list, key) {
  const table = $('.tbl', list);
  if (!table || matchMedia('(max-width: 640px)').matches) return;
  const store = 'crm-columns:' + key;
  const heads = $$('thead th', table);
  const name = (th, i) => th.textContent.trim() || `#${i}`;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(store) || '{}'); } catch { saved = {}; }
  const fit = () => { table.style.width = heads.reduce((n, th) => n + th.offsetWidth, 0) + 'px'; };
  const freeze = () => {
    if (table.classList.contains('fixed')) return;
    heads.forEach((th) => { th.style.width = th.offsetWidth + 'px'; });
    table.classList.add('fixed');
    fit();
  };
  if (Object.keys(saved).length) {
    freeze();
    heads.forEach((th, i) => { if (saved[name(th, i)]) th.style.width = saved[name(th, i)] + 'px'; });
    fit();
  }
  heads.forEach((th, i) => {
    if (i === heads.length - 1 || $('[data-all]', th)) return;
    const grip = document.createElement('span');
    grip.className = 'dt-grip';
    grip.title = 'Drag to resize · double-click to reset';
    th.append(grip);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      freeze();
      const x0 = e.clientX;
      const w0 = th.offsetWidth;
      grip.setPointerCapture(e.pointerId);
      table.classList.add('resizing');
      const move = (m) => { th.style.width = Math.min(560, Math.max(60, w0 + m.clientX - x0)) + 'px'; fit(); };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        table.classList.remove('resizing');
        saved[name(th, i)] = th.offsetWidth;
        localStorage.setItem(store, JSON.stringify(saved));
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
    });
    grip.addEventListener('dblclick', () => {
      localStorage.removeItem(store);
      saved = {};
      heads.forEach((h) => { h.style.width = ''; });
      table.style.width = '';
      table.classList.remove('fixed');
    });
  });
}

/* ---------- Saving one field ---------- */

const CLIENT_FIELDS = ['name', 'type', 'phone', 'email', 'address', 'city', 'district', 'state', 'pin', 'gstin', 'eloraInstituteId',
  'rsoName', 'rsoApprovalNo', 'nabhStatus', 'nabhNo', 'nabhValidUntil', 'nabhNextAssessment'];
const MACHINE_FIELDS = ['clientId', 'siteId', 'modality', 'make', 'model', 'serialNo', 'aerbEquipmentId', 'aerbStatus', 'licenceRegNo',
  'tubeSerial', 'maxKvp', 'maxMa', 'maxMas', 'ratedContinuousMa', 'room', 'installationDate', 'lastQaDate', 'qaFrequencyMonths', 'status'];
const pick = (from, keys) => Object.fromEntries(keys.map((k) => [k, from[k] ?? null]));

/**
 * Changes some fields of a client. It reads the client as saved now, so nothing typed elsewhere is lost, lets
 * `change(body)` alter only what was edited, and saves it through the same PUT and checks as the client form.
 * Contacts keep their ids.
 */
export async function saveClient(id, change) {
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  const body = { ...pick(c, CLIENT_FIELDS), contacts: c.contacts.map((k) => pick(k, ['id', 'name', 'designation', 'phone', 'email', 'isPrimary'])) };
  change(body);
  await put(`/api/clients/${encodeURIComponent(id)}`, body);
}

/** The same for a machine, through the machine form's PUT. */
export async function saveMachine(id, change) {
  const m = await get(`/api/equipment/${encodeURIComponent(id)}`);
  const body = pick(m, MACHINE_FIELDS);
  change(body);
  await put(`/api/equipment/${encodeURIComponent(id)}`, body);
}

/* ---------- Editing a cell in place ---------- */

/**
 * Cells with data-edit="field" data-row="index" get a pen that shows on hover. Clicking it opens the field right
 * there. fields[field] = { label, inputs: [{ name, label, type?, options?, value(row) }], save(row, values) }.
 * Enter saves, Esc cancels. A refused save keeps the editor open with the reason, and nothing is changed.
 */
export function inlineEdit(list, rows, fields, refresh) {
  $$('td[data-edit]', list).forEach((td) => {
    const field = fields[td.dataset.edit];
    if (!field) return;
    td.classList.add('dt-editable');
    td.insertAdjacentHTML('beforeend', `<button type="button" class="dt-pen" aria-label="Edit ${esc(field.label)}">${PEN}</button>`);
    $('.dt-pen', td).addEventListener('click', (e) => { e.stopPropagation(); open(td, field); });
  });

  function open(td, field) {
    const row = rows[Number(td.dataset.row)];
    const before = td.innerHTML;
    const control = (input) => {
      const value = input.value(row) ?? '';
      const attrs = `name="${esc(input.name)}" aria-label="${esc(input.label)}" placeholder="${esc(input.label)}"`;
      return input.options
        ? `<select ${attrs}>${Object.entries(input.options).map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
        : `<input ${attrs} type="${input.type || 'text'}" value="${esc(value)}">`;
    };
    td.classList.add('editing');
    td.innerHTML = `<form class="dt-form" novalidate><div class="dt-inputs">${field.inputs.map(control).join('')}</div>
      <div class="dt-btns"><button class="dt-ok" aria-label="Save">${SVG('<path d="m3 8.5 3 3 7-7"/>')}</button><button type="button" class="dt-no" aria-label="Cancel">${SVG('<path d="m4 4 8 8M12 4l-8 8"/>')}</button></div>
      <span class="dt-err" role="alert"></span></form>`;
    const form = $('form', td);
    const first = $('input, select', form);
    first.focus();
    if (first.select) first.select();
    const cancel = () => {
      td.classList.remove('editing');
      td.innerHTML = before;
      $('.dt-pen', td).addEventListener('click', (e) => { e.stopPropagation(); open(td, field); });
    };
    $('.dt-no', form).addEventListener('click', cancel);
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const values = Object.fromEntries(field.inputs.map((i) => [i.name, form.elements[i.name].value.trim()]));
      const ok = $('.dt-ok', form);
      ok.disabled = true;
      try {
        await field.save(row, values);
        toast(`${field.label} saved`);
        await refresh();
      } catch (error) {
        ok.disabled = false;
        $('.dt-err', form).textContent = error.message;
      }
    });
  }
}
