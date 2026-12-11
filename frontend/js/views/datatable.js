/*
 * What the list tables share: an Export menu, columns that can be dragged wider, and editing a cell in place.
 * Export fetches every page, and an edit saves through the same API and checks as the full form, then reloads the
 * list, so what is shown is always what is saved.
 */
import { $, $$, esc, field, get, input, modal, post, put, query, refuse, toast, warning } from '../core.js';

const SVG = (path) => `<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const DOWNLOAD_ICON = SVG('<path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10"/>');
const CHEVRON = SVG('<path d="m4 6 4 4 4-4"/>');
const PEN = SVG('<path d="M11 2.5 13.5 5 6 12.5 3 13l.5-3z"/><path d="m9.5 4 2.5 2.5"/>');

/* ---------- Export menu ---------- */

const closeMenus = (root = document) => $$('.dt-pop', root).forEach((pop) => {
  pop.hidden = true;
  pop.previousElementSibling.setAttribute('aria-expanded', 'false');
});
// One listener for every list: a click outside an open menu closes it.
document.addEventListener('click', (e) => { if (!e.target.closest('.dt-menu')) closeMenus(); });

const SWAP_ICON = SVG('<path d="M5 13V3M2.5 5.5 5 3l2.5 2.5M11 3v10M8.5 10.5 11 13l2.5-2.5"/>');
const IN_ICON = SVG('<path d="M8 10V2M5 4.5 8 2l3 2.5"/><path d="M2.5 9.5v2.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V9.5"/>');
const GO_ICON = SVG('<path d="M6 3.5 10.5 8 6 12.5"/>');

const ioItem = (attrs, tone, ic, title, note) => `<${attrs.startsWith('href') ? 'a' : 'button type="button"'} role="menuitem" class="io-item" ${attrs}>
  <span class="io-ic ${tone}">${ic}</span><span class="io-txt"><b>${title}</b><small>${note}</small></span><span class="io-go">${GO_ICON}</span></${attrs.startsWith('href') ? 'a' : 'button'}>`;

/**
 * One Import / Export menu for the end of a list's filter row: bringing a sheet in and taking the list out sit together.
 * Nothing for a role that may do neither. `importHref` adds the import; without it the button is just Export.
 */
export const listTools = (canExport, { importHref = '' } = {}) => {
  if (!canExport && !importHref) return '';
  const label = importHref && canExport ? 'Import / Export' : importHref ? 'Import' : 'Export';
  return `<div class="dt-tools">
  <div class="dt-menu io-menu"><button type="button" class="btn sm io-btn" data-menu aria-haspopup="menu" aria-expanded="false">${importHref && canExport ? SWAP_ICON : importHref ? IN_ICON : DOWNLOAD_ICON}<span>${label}</span>${CHEVRON}</button>
    <div class="dt-pop io-pop" role="menu" aria-label="${label}" hidden>
      ${importHref ? ioItem(`href="${importHref}" data-import`, 'in', IN_ICON, 'Upload from Excel', '.xlsx or .csv') : ''}
      ${canExport ? ioItem('data-export="csv"', 'xl', DOWNLOAD_ICON, 'Export to Excel (CSV)', 'Opens in Excel or Google Sheets') : ''}
    </div></div>
</div>`;
};

/**
 * Opens and closes the menu (arrow keys move through it); `exportAs()` writes the CSV. With `importWith(button)`,
 * "Upload from Excel" opens the import over the list (the link's own page is kept for old bookmarks only).
 */
export function wireListTools(box, { exportAs = async () => {}, importWith = null } = {}) {
  const close = () => closeMenus(box);
  const importItem = $('[data-import]', box);
  if (importItem && importWith) importItem.addEventListener('click', (e) => {
    e.preventDefault();
    close();
    importWith($('.io-btn', box) || importItem);
  });
  $$('[data-menu]', box).forEach((button) => button.addEventListener('click', () => {
    const pop = button.nextElementSibling;
    const opening = pop.hidden;
    close();
    pop.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
    if (opening) $('[role=menuitem]', pop).focus();
  }));
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const open = $('.dt-pop:not([hidden])', box);
      close();
      if (open) open.previousElementSibling.focus();
      return;
    }
    const pop = e.target.closest('.dt-pop');
    if (!pop || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const items = $$('[role=menuitem]', pop);
    const at = items.indexOf(e.target.closest('[role=menuitem]'));
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    items[(next + items.length) % items.length].focus();
  });
  $$('[data-export]', box).forEach((b) => b.addEventListener('click', async () => {
    close();
    try { await exportAs(b.dataset.export); } catch (error) { toast(error.message, 'bad'); }
  }));
}

/** Every row of a list, page by page, with the filters on screen. */
export async function fetchAll(url, state) {
  const rows = [];
  for (let page = 1; ; page++) {
    const r = await get(url + query({ ...state, page, size: 100 }));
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

/** Saves rows as a CSV that Excel opens (columns: [label, value(row)]). */
export function download(name, columns, rows) {
  const text = '﻿' + [columns.map(([label]) => csvCell(label)).join(','), ...rows.map((row) => columns.map(([, value]) => csvCell(value(row))).join(','))].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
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
      // Ends on release, and also when the browser takes the pointer away (an alert, a lost window), so the
      // table never stays in resizing mode.
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('lostpointercapture', up);
        table.classList.remove('resizing');
        saved[name(th, i)] = th.offsetWidth;
        localStorage.setItem(store, JSON.stringify(saved));
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('lostpointercapture', up);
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

/* ---------- Row actions ("⋯") and deleting with a typed name ---------- */

const ACTION_ICONS = {
  edit: '<path d="M11 2.5 13.5 5 6 12.5 3 13l.5-3z"/><path d="m9.5 4 2.5 2.5"/>',
  login: '<circle cx="5.5" cy="10.5" r="3"/><path d="m7.6 8.4 6-6M11 5l2 2M12.5 3.5l1.5 1.5"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>',
  user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5a5 5 0 0 1 10 0"/>',
  delete: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4"/>',
  more: '<circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/>'
};
const actionIcon = (name) => SVG(ACTION_ICONS[name]);

/**
 * The Actions cell of a row: "⋯" springs out its icons one after another. items: [{ icon, label, href }] for a link,
 * a button { icon, label, act } that calls onAct(act, row), or { icon: 'delete', label } for the row's delete.
 * `row` is the row's index (or id), handed back to onDelete / onAct.
 */
export const rowActions = (name, row, items) => `<div class="row-act">
  <button type="button" class="ra-more" data-more aria-expanded="false" aria-label="Actions for ${esc(name)}" title="Actions">${actionIcon('more')}</button>
  <div class="ra-icons" role="group" aria-label="Actions for ${esc(name)}">${items.map((it) => it.href
    ? `<a class="ra-btn" href="${esc(it.href)}" title="${esc(it.label)}" aria-label="${esc(it.label)} – ${esc(name)}">${actionIcon(it.icon)}</a>`
    : it.act
      ? `<button type="button" class="ra-btn" data-act="${esc(it.act)}" data-row="${row}" title="${esc(it.label)}" aria-label="${esc(it.label)} – ${esc(name)}">${actionIcon(it.icon)}</button>`
      : `<button type="button" class="ra-btn bad" data-delete="${row}" title="${esc(it.label)}" aria-label="${esc(it.label)} – ${esc(name)}">${actionIcon(it.icon)}</button>`).join('')}
  </div></div>`;

/** Opens and folds the row actions in `list`; Delete calls onDelete(row), another button onAct(act, row). Esc or a click elsewhere folds them. */
export function wireRowActions(list, onDelete, onAct = () => {}) {
  const closeAll = (except) => $$('.row-act.open', list).forEach((a) => {
    if (a === except) return;
    a.classList.remove('open');
    $('.ra-more', a).setAttribute('aria-expanded', 'false');
  });
  $$('[data-more]', list).forEach((b) => b.addEventListener('click', () => {
    const box = b.closest('.row-act');
    const opening = !box.classList.contains('open');
    closeAll(box);
    box.classList.toggle('open', opening);
    b.setAttribute('aria-expanded', String(opening));
    if (opening) $('.ra-btn', box).focus();
  }));
  $$('[data-delete]', list).forEach((b) => b.addEventListener('click', () => { closeAll(); onDelete(Number(b.dataset.delete)); }));
  $$('[data-act]', list).forEach((b) => b.addEventListener('click', () => { closeAll(); onAct(b.dataset.act, Number(b.dataset.row)); }));
  // The list box can stay across redraws, so these are wired once.
  if (list.dataset.actions) return;
  list.dataset.actions = '1';
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // The icons hide on closing, so focus goes back to their "⋯".
    const open = e.target.closest && e.target.closest('.row-act.open');
    closeAll();
    if (open) $('.ra-more', open).focus();
  });
  const outside = (e) => {
    if (!list.isConnected) { document.removeEventListener('click', outside); return; }
    if (!e.target.closest('.row-act')) closeAll();
  };
  document.addEventListener('click', outside);
}

/**
 * Delete as GitHub deletes a repository: the button wakes up only when `word` (a name or serial number) is typed
 * exactly. The server checks again and refuses a record that has history. `remove` replaces the POST to `url`.
 */
export function confirmDelete({ title, note, word, what, url, remove, done }) {
  modal({
    title, submit: `Delete this ${what}`, danger: true,
    body: `${warning(note)}${field('confirm', `To confirm, type "${esc(word)}"`, input('confirm', '', 'autocomplete="off" spellcheck="false"'), { required: true })}`,
    onSubmit: async ({ confirm }) => {
      if ((confirm || '') !== word) refuse('confirm', `Type it exactly as shown: ${word}`);
      await (remove ? remove() : post(url, { confirm }));
      toast(`${word} deleted`);
      await done();
    }
  });
  const dialog = $('#modal form');
  const go = $('.btn.pri', dialog);
  const typed = dialog.elements.confirm;
  const sync = () => { go.disabled = typed.value !== word; };
  typed.addEventListener('input', sync);
  sync();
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
