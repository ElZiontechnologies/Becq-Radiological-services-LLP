/* Pieces used by more than one CRM page. */
import {
  $, $$, ApiError, MODALITIES, PAGE_SIZE, badge, busy, can, countUp, debounce, dueBadge, empty, enter, esc, fmtDate, get, hasPage, icon, modality, onClick, post, query,
  skeleton, table, toast
} from '../core.js';
import { hospitalLink, makeModel } from '../domain.js';

/** Shows placeholders, runs `work`, and shows a plain message instead when the data can't be loaded. */
export async function load(box, work, rows = 6) {
  box.innerHTML = skeleton(rows);
  try {
    await work();
    enter(box);
    countUp(box);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    box.innerHTML = empty(error.message, '<button class="btn" data-retry>Try again</button>');
    $('[data-retry]', box).addEventListener('click', () => load(box, work, rows));
  }
}

export const go = (hash) => { location.hash = hash; };

/** True when the role may; otherwise says so in the box. */
export function allowed(box, may, what) {
  if (!may) box.innerHTML = empty(`Your role is not allowed to ${what}`);
  return may;
}

/**
 * Loads a list into [data-list] and again after every change of the search box or a [data-f] filter. A paged list
 * (`page` in state) shows PAGE_SIZE rows a page. `address()` says which filters to keep in the address, so Back and
 * reload return to the same list. Returns a function that loads it again.
 */
export function filterList(box, { state, path, url, address = () => state, changed = () => {}, draw,
  fetchList = () => get(url + query(state)) }) {
  const list = $('[data-list]', box);
  if ('page' in state) state.size = PAGE_SIZE;
  let asked = 0;
  const refresh = () => {
    // A late keystroke must not change the address of the page opened after this one.
    if (!box.isConnected) return;
    const mine = ++asked;
    if (path) history.replaceState(null, '', '#' + path + query({ ...address(), size: '' }));
    changed();
    load(list, async () => {
      const r = await fetchList();
      // A slower answer to an earlier filter must not replace a newer one.
      if (mine !== asked) return;
      // Rows were removed since this page was opened: show the last page there is.
      if (state.page > 1 && !r.items.length && r.total > 0) {
        state.page = Math.ceil(r.total / r.pageSize);
        refresh();
        return;
      }
      draw(list, r);
      onClick(list, '[data-go]', (b) => { state.page = Number(b.dataset.go); refresh(); toTop(); });
    });
  };
  // A new page starts at its first row, not where the pager was.
  const toTop = () => { if (list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' }); };
  const set = (key, value) => {
    state[key] = value;
    if ('page' in state) state.page = 1;
    refresh();
  };
  const search = $('[data-search]', box);
  if (search) search.addEventListener('input', debounce(() => set('q', search.value)));
  $$('[data-f]', box).forEach((f) => f.addEventListener('change', () => set(f.dataset.f, f.value)));
  refresh();
  return refresh;
}

/** A button that acts on the ticked rows and shows how many there are. */
export function countButton(button, label) {
  return (ids) => {
    button.disabled = !ids.length;
    button.textContent = `${label} (${ids.length})`;
  };
}

/**
 * A search box that picks one active client. Calls onPick(client or null).
 * A select would have to load every client, and there can be thousands.
 */
export function clientPicker(box, { onPick, preset = null, locked = false }) {
  box.innerHTML = `<div class="picker"><input id="f-clientId" type="text" role="combobox" aria-expanded="false" autocomplete="off" placeholder="Type a client name, city or GSTIN" ${locked ? 'disabled' : ''}><div class="picker-list" hidden></div></div>`;
  const text = $('input', box);
  const list = $('.picker-list', box);
  let picked = null;
  let asked = 0;
  const label = (c) => `${c.name} · ${c.city}`;
  const pick = (client) => {
    picked = client;
    text.value = client ? label(client) : '';
    hide();
    onPick(client);
  };
  const hide = () => { list.hidden = true; text.setAttribute('aria-expanded', 'false'); };
  const search = async () => {
    const mine = ++asked;
    let found;
    try { found = await get('/api/clients' + query({ q: text.value, active: true })); } catch (error) { toast(error.message, 'bad'); return; }
    if (mine !== asked || document.activeElement !== text) return;
    list.innerHTML = found.items.slice(0, 12).map((c) => `<button type="button" data-id="${c.id}"><b>${esc(c.name)}</b><span>${esc(c.clientCode)} · ${esc(c.city)}</span></button>`).join('') || '<div class="picker-empty">No active client found</div>';
    list.hidden = false;
    text.setAttribute('aria-expanded', 'true');
    $$('button', list).forEach((b) => b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      pick(found.items.find((c) => c.id === Number(b.dataset.id)));
    }));
  };
  const later = debounce(search, 200);
  text.addEventListener('input', () => {
    if (picked) { picked = null; onPick(null); }
    later();
  });
  text.addEventListener('focus', () => { if (!picked) search(); });
  text.addEventListener('blur', () => { hide(); if (!picked) text.value = ''; });
  text.addEventListener('keydown', (e) => {
    const buttons = $$('button', list);
    if (list.hidden || !buttons.length) return;
    const at = buttons.findIndex((b) => b.classList.contains('on'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = (at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1) + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % buttons.length;
      buttons.forEach((b, i) => b.classList.toggle('on', i === next));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (buttons[at] || buttons[0]).dispatchEvent(new MouseEvent('mousedown', { cancelable: true }));
    } else if (e.key === 'Escape') {
      hide();
    }
  });
  if (preset) {
    picked = preset;
    text.value = label(preset);
  }
}

/** The machine table used by the register, the due page and the client page. */
/**
 * Machines with their icons. `actions(m, i)` fills an "Actions" column; otherwise the last column holds Start QA and
 * is left out while no row has one, so the table never ends in an empty column.
 */
export function machineTable(rows, { client = true, pick = null, actions = null } = {}) {
  const last = rows.map((m, i) => actions ? actions(m, i) : startQa(m));
  const lastColumn = actions || last.some(Boolean);
  const heads = [
    ...(pick ? ['<input type="checkbox" data-all aria-label="Select all">'] : []),
    'Modality', 'Serial no.', ...(client ? ['Client'] : []), 'Make / model', 'Location', 'Next due', 'QA status', ...(lastColumn ? [actions ? 'Actions' : ''] : [])
  ];
  return table(heads, rows.map((m, i) => `<tr>
    ${pick ? `<td class="pick"><input type="checkbox" data-pick="${m.id}" aria-label="Select ${esc(m.serialNo)}" ${pick(m) ? '' : 'disabled'}></td>` : ''}
    <td>${modality(m.modality)}</td>
    <td class="nw"><a href="#equipment-register/${m.id}"><b>${esc(m.serialNo)}</b></a></td>
    ${client ? `<td>${hospitalLink(m)}<small>${esc(m.clientCity)}</small></td>` : ''}
    <td>${esc(makeModel(m) || '–')}</td>
    <td>${esc(m.room || '–')}</td>
    <td class="nw">${fmtDate(m.nextDueDate)}</td>
    <td>${dueBadge(m)}${m.status === 'UNDER_REPAIR' ? ' ' + badge('Under repair', 'amber') : m.status === 'DECOMMISSIONED' ? ' ' + badge('Decommissioned') : ''}</td>
    ${lastColumn ? `<td class="${actions ? 'act-cell' : 'right'}">${last[i]}</td>` : ''}</tr>`));
}

/** A machine's modality as QA Testing names its tabs. */
const QA_TAB = {
  FIXED_RADIOGRAPHY: 'FIXED', MOBILE_PORTABLE_RADIOGRAPHY: 'MOBILE', C_ARM: 'CARM', CATH_LAB: 'CATH', MAMMOGRAPHY: 'MAMMO',
  IOPA: 'IOPA', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD'
};
/** QA Testing on the machine's own type of test (C-Arm, OPG, …), which opens that machine's test or starts one. */
export const qaLink = (m) => '#qa' + (QA_TAB[m.modality] ? '/' + QA_TAB[m.modality] : '')
  + query({ equipment: m.equipmentId || m.id, request: m.requestId });
export const startQa = (m) => !hasPage('qa') || m.status === 'DECOMMISSIONED' ? ''
  : `<a class="btn sm quiet" href="${qaLink(m)}">Start QA ${icon('arrow')}</a>`;

/** Wires the row checkboxes of a machineTable. Calls onChange(ids) after every change. */
export function wirePicks(box, onChange) {
  const boxes = $$('[data-pick]:not(:disabled)', box);
  const all = $('[data-all]', box);
  const report = () => {
    const ids = boxes.filter((b) => b.checked).map((b) => Number(b.dataset.pick));
    if (all) {
      all.checked = ids.length > 0 && ids.length === boxes.length;
      all.indeterminate = ids.length > 0 && ids.length < boxes.length;
    }
    onChange(ids);
  };
  boxes.forEach((b) => b.addEventListener('change', report));
  if (all) all.addEventListener('change', () => { boxes.forEach((b) => { b.checked = all.checked; }); report(); });
  report();
}

/* The tick boxes of a list's rows, as in the register: one in the head (all) and one per row. */
export const PICK_ALL = '<input type="checkbox" data-all aria-label="Select all">';
export const pickCell = (id, label) => `<td class="pick"><input type="checkbox" data-pick="${id}" aria-label="Select ${esc(label)}"></td>`;

/**
 * The ticked rows of the page on screen, for the list's export: while any are ticked its Import / Export menu offers
 * "Export selected (n)" and the export takes just those rows. A new search, filter or page clears the ticks.
 */
export function exportPicks(filters) {
  let rows = [];
  const title = $('[data-export] .io-txt b', filters);
  const plain = title ? title.textContent : '';
  const show = () => { if (title) title.textContent = rows.length ? `Export selected (${rows.length})` : plain; };
  return {
    /** Wires the boxes of a freshly drawn page: `items` are its rows, each box's data-pick is the row's place in them. */
    wire(list, items) {
      wirePicks(list, (at) => { rows = items.filter((_, i) => at.includes(i)); show(); });
    },
    /** For a list whose boxes are wired already (by machine id): the rows now ticked. */
    set(picked) { rows = picked; show(); },
    clear() { rows = []; show(); },
    get rows() { return rows; }
  };
}

/** Clients where one visit covers several machines, each with "Create one request". */
export function bundleCards(bundles) {
  return bundles.map((b) => `<div class="bundle"><div><b>${esc(b.clientName)}</b> <small>${esc(b.clientCity)}</small>
    <div class="bundle-list">${b.machines.map((m) => `<span>${esc(MODALITIES[m.modality])} ${esc(m.serialNo)} ${dueBadge(m)}</span>`).join('')}</div></div>
    ${can.editRequests() ? `<button class="btn pri sm" data-bundle="${b.clientId}">Create one request</button>` : ''}</div>`).join('');
}

export const wireBundles = (box, bundles) => onClick(box, '[data-bundle]', (button) => {
  const bundle = bundles.find((b) => b.clientId === Number(button.dataset.bundle));
  createRequests(button, bundle.machines.map((m) => m.id));
});

/** One NEW request per client for these machines. */
export const createRequests = (button, equipmentIds) => busy(button, async () => {
  const { created } = await post('/api/requests/bulk', { equipmentIds, notes: null });
  toast(`Created ${created.map((r) => r.requestNo).join(', ')}`);
  go(created.length === 1 ? `service/${created[0].id}` : 'service?status=NEW');
});
