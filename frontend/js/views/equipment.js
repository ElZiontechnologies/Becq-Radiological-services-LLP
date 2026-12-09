/* Equipment Register: list, hospital view, due tracking, Excel import, form and the machine page. */
import {
  $, $$, AERB, CLIENT_TYPES, EQUIPMENT_STATUS, MODALITIES, SERVICE_TYPES, STATES, badge, busy, can, debounce, dueBadge, empty, esc, facts, field, fmtDate, fmtMonth, get, icon,
  input, itemBadge, modal, modality, nextDue, onClick, options, pageHead, pager, plural, post, printHtml, put, query, reasonField, refuse, requireReason,
  searchBox, select, table, timeline, toast, today, undoToast, warning
} from '../core.js';
import { importWizard } from './importer.js';
import { EQUIPMENT_IMPORT_FIELDS } from '../import-fields.js';
import { hospitalLink, initials, joined, mailLink, makeModel, primaryContact, rsoOf, telLink } from '../domain.js';
import { machineScan, qrBox, qrSvg } from '../qr.js';
import { dayLabel, dayMs, mountSkyline } from '../widgets/skyline.js';
import { machineScanPage } from './scan.js';
import {
  confirmDelete, download, fetchAll, inlineEdit, listTools, resizableColumns, rowActions, saveClient, saveMachine, wireListTools, wireRowActions
} from './datatable.js';
import {
  allowed, bundleCards, clientPicker, countButton, createRequests, exportPicks, filterList, go, load, machineTable, startQa, wireBundles, wirePicks
} from './shared.js';
import { onSave, previewLines, studio, studioForm } from './studio.js';

export function equipmentPage(box, { params, query: q }) {
  const [id, action] = params;
  if (id === 'due') return duePage(box, q);
  if (id === 'import') return importPage(box);
  if (id === 'hospital' && action) return load(box, () => hospitalPage(box, action));
  if (id === 'new') return load(box, async () => {
    const [client, settings] = await Promise.all([presetClient(q.get('client')), get('/api/crm/settings')]);
    formPage(box, null, client, settings.qaFrequencyMonths);
  });
  if (id && action === 'edit') return load(box, async () => formPage(box, await get(`/api/equipment/${encodeURIComponent(id)}`), null));
  if (id && action === 'scan') return machineScanPage(box, id);
  if (id) return load(box, () => machinePage(box, id));
  return listPage(box, q);
}

async function presetClient(id) {
  if (!id) return null;
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  return c.active ? c : null;
}

/* ---------- QR stickers ---------- */

const printStickers = (machines) => printHtml(`<div class="stickers">${machines.map((m) => `<div class="sticker">${qrSvg(machineScan(m.id))}<div><b>${esc(MODALITIES[m.modality])}</b><span>${esc(m.clientName)}</span><span>S/N ${esc(m.serialNo)}</span><span>Next QA: ${m.nextDueDate ? fmtDate(m.nextDueDate) : 'not on record'}</span></div></div>`).join('')}</div>`);

/* ---------- List ---------- */

function listPage(box, q) {
  const state = { q: q.get('q') || '', modality: q.get('modality') || '', status: q.get('status') || '', page: Number(q.get('page')) || 1 };
  // Cards by default; the table keeps the eLORA columns, editing in place and picking machines for QR stickers.
  const cards = q.get('view') !== 'table';
  box.innerHTML = pageHead('Equipment Register', `<a class="btn" href="#equipment-register/due">Due tracking</a>
    ${cards ? '' : '<button class="btn" data-print disabled>Print QR stickers (0)</button>'}
    ${can.editEquipment() ? '<a class="btn pri" href="#equipment-register/new" data-new>+ New machine</a>' : ''}`) +
    `<div class="filters">
      ${searchBox('Search serial, client, make, model or AERB ID  ( / )', state.q)}
      <select data-f="modality" aria-label="Modality">${options(MODALITIES, state.modality, 'All modalities')}</select>
      <select data-f="status" aria-label="Status">${options(EQUIPMENT_STATUS, state.status, 'Any status')}</select>
      <div class="seg views" role="group" aria-label="View"><button type="button" data-view="cards" class="${cards ? 'on' : ''}" aria-pressed="${cards}" aria-label="Cards" title="Cards">${icon('cards')}</button><button type="button" data-view="table" class="${cards ? '' : 'on'}" aria-pressed="${!cards}" aria-label="Table" title="Table">${icon('table')}</button></div>
      ${listTools(can.exportClients(), { importHref: can.editEquipment() ? '#equipment-register/import' : '' })}
    </div><div data-list></div>`;
  const pageAddress = () => ({ ...state, page: state.page > 1 ? state.page : '', view: cards ? '' : 'table' });
  onClick(box, '[data-view]', (b) => { if ((b.dataset.view === 'cards') !== cards) go('equipment-register' + query({ ...state, page: '', view: cards ? 'table' : '' })); });
  // In the table, ticked machines export on their own (the cards have no ticks).
  const picks = exportPicks($('.filters', box));
  wireListTools($('.filters', box), {
    exportAs: async () => download('becq-equipment-register', REGISTER_CSV,
      picks.rows.length ? picks.rows : await fetchAll('/api/equipment', { ...state, page: '' }))
  });
  const nothing = (list) => {
    list.innerHTML = empty(state.q || state.modality || state.status ? 'No machine matches these filters' : 'No machines yet');
  };
  if (cards) {
    // Hospitals four to a row, CARD_PAGE to a page, with the pager and "shown / all" under them. Every card is
    // fetched once per filter; turning a page only shows another slice of them.
    let cardPage = state.page;
    delete state.page;
    let all = [];
    let fresh = false;
    const showPage = (list) => {
      const pages = Math.max(1, Math.ceil(all.length / CARD_PAGE));
      cardPage = Math.min(Math.max(1, cardPage), pages);
      const shown = all.slice((cardPage - 1) * CARD_PAGE, cardPage * CARD_PAGE);
      list.innerHTML = `<div class="wide-list"><div class="card-scroll"><div class="hcards">${shown.map(hospitalCard).join('')}</div></div></div>`
        + pager({ total: all.length, pageSize: CARD_PAGE, page: cardPage }, { go: 'data-card-page', count: true });
      fitChips(list);
      // A click anywhere on a card (not on a machine chip) opens the hospital here in the register.
      $$('.hcard', list).forEach((card) => card.addEventListener('click', (e) => {
        if (!e.target.closest('a')) go($('.hcard-name', card).getAttribute('href').slice(1));
      }));
      onClick(list, '[data-card-page]', (b) => {
        cardPage = Number(b.dataset.cardPage);
        showPage(list);
        const top = $('.card-scroll', list);
        if (top) top.scrollTop = 0;
        if (list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' });
      });
      history.replaceState(null, '', '#equipment-register' + query({ ...state, page: cardPage > 1 ? cardPage : '' }));
    };
    filterList(box, {
      state,
      path: 'equipment-register',
      address: () => ({ ...state, view: '' }),
      // A new search or filter starts again at the first page; the page in the address counts only when opened.
      changed: () => { if (fresh) cardPage = 1; fresh = true; },
      fetchList: async () => {
        const items = await fetchAll('/api/equipment/cards', state);
        return { items, total: items.length };
      },
      draw: (list, r) => {
        if (!r.items.length) return nothing(list);
        all = r.items;
        showPage(list);
      }
    });
    const list = $('[data-list]', box);
    const refit = debounce(() => fitChips(list), 150);
    const onResize = () => { if (box.isConnected) refit(); else removeEventListener('resize', onResize); };
    addEventListener('resize', onResize);
    return;
  }
  const print = $('[data-print]', box);
  const count = countButton(print, 'Print QR stickers');
  let chosen = [];
  const refresh = filterList(box, {
    state,
    path: 'equipment-register',
    url: '/api/equipment',
    address: pageAddress,
    changed: () => { count([]); picks.clear(); },
    draw: (list, r) => {
      if (!r.items.length) return nothing(list);
      list.innerHTML = `<div class="wide-list">${registerTable(r.items)}</div>` + pager(r, 'machine');
      wirePicks(list, (ids) => {
        chosen = r.items.filter((m) => ids.includes(m.id));
        count(ids);
        picks.set(chosen);
      });
      resizableColumns(list, 'register');
      // Hospital fields need the client role, the serial number the machine role.
      inlineEdit(list, r.items, {
        ...(can.editClients() ? CLIENT_EDITS : {}),
        ...(can.editEquipment() ? MACHINE_EDITS : {})
      }, refresh);
      if (can.editEquipment()) wireRowActions(list, (i) => deleteMachine(r.items[i], refresh));
    }
  });
  print.addEventListener('click', () => printStickers(chosen));
}

/** Hospital cards on one page of the register's card view (four rows of four). */
const CARD_PAGE = 16;

/** Short machine names that fit a chip; the chip's title has the full name, serial number and next QA. */
const SHORT_MODALITY = {
  FIXED_RADIOGRAPHY: 'X-ray', MOBILE_PORTABLE_RADIOGRAPHY: 'Mobile X-ray', C_ARM: 'C-Arm', CATH_LAB: 'Cath lab', MAMMOGRAPHY: 'Mammo',
  IOPA: 'IOPA', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD'
};
/**
 * Every card keeps the same size: the chips that do not fit the chip area are hidden and counted on a "+N" chip, which
 * opens the hospital's machines in the table. Run after drawing and when the window changes size.
 */
function fitChips(list) {
  $$('.hchips', list).forEach((box) => {
    const chips = $$('.hchip:not(.more)', box);
    const more = $('.more', box);
    chips.forEach((c) => { c.hidden = false; });
    more.hidden = true;
    if (box.scrollHeight <= box.clientHeight) return;
    more.hidden = false;
    let shown = chips.length;
    while (shown > 0 && box.scrollHeight > box.clientHeight) {
      chips[--shown].hidden = true;
      more.textContent = `+${chips.length - shown}`;
      more.title = plural(chips.length - shown, 'more machine');
    }
  });
}

/**
 * One hospital, always the same size: name, city and state, client ID, a small chip for each machine (opens the
 * machine) and the number of machines. The name opens the hospital.
 */
function hospitalCard(h) {
  const place = joined([h.city, h.state], ', ');
  const chip = (m) => `<a class="hchip" href="#equipment-register/${m.id}" title="${esc(joined([MODALITIES[m.modality], `S/N ${m.serialNo}`,
    m.nextDueDate ? `Next QA ${fmtDate(m.nextDueDate)}` : 'No QA on record'], ' · '))}">${esc(SHORT_MODALITY[m.modality] || MODALITIES[m.modality])}</a>`;
  // A notched card: everything sits on the cover; the open arrow nests in a notch cut from its bottom-right corner.
  const open = `#equipment-register/hospital/${h.id}`;
  return `<article class="hcard${h.active ? '' : ' off'}">
    <div class="hcard-cover" data-wm="${esc(initials(h.name))}">
      <div class="hcard-head">
        <span class="hcard-mark" aria-hidden="true">${esc(initials(h.name))}</span>
        <div class="hcard-title">
          <a class="hcard-name" href="${open}" title="${esc(h.name)}">${esc(h.name)}</a>
          <span class="hcard-place">${esc(place)}${h.active ? '' : ' · inactive'}</span>
        </div>
      </div>
      <div class="hcard-body">
        <div class="hchips">${h.machines.map(chip).join('')}<a class="hchip more" href="${open}" hidden></a></div>
        <div class="hcard-foot"><b data-count>${h.machines.length}</b><span>${h.machines.length === 1 ? 'machine' : 'machines'}</span></div>
      </div>
    </div>
    <i class="hcard-notch" aria-hidden="true"></i><i class="hcard-fillet hf-up" aria-hidden="true"></i><i class="hcard-fillet hf-side" aria-hidden="true"></i>
    <a class="hcard-go" href="${open}" aria-label="Open ${esc(h.name)}" title="Open ${esc(h.name)}">
      <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg></a>
  </article>`;
}

const address = (m) => joined([m.clientAddress, m.clientDistrict, m.clientState, m.clientPin], ', ');
/** The register's columns in a CSV, as the table shows them. */
const REGISTER_CSV = [
  ['Client name', (m) => m.clientName], ['Address', address], ['Licensee', (m) => m.rsoName],
  ['Reg. mobile no.', (m) => m.clientPhone], ['Reg. mail ID', (m) => m.clientEmail], ['Ins. eLORA no.', (m) => m.eloraInstituteId],
  ['Machine', (m) => MODALITIES[m.modality]], ['Serial no.', (m) => m.serialNo], ['Make / model', (m) => makeModel(m)],
  ['Next QA', (m) => m.nextDueDate], ['QA status', (m) => m.dueStatus]
];
/** The columns of a machineTable (due tracking, a hospital's machines) in a CSV. */
const MACHINE_CSV = [
  ['Client name', (m) => m.clientName], ['City', (m) => m.clientCity], ['Machine', (m) => MODALITIES[m.modality]],
  ['Serial no.', (m) => m.serialNo], ['Make / model', (m) => makeModel(m)], ['Location', (m) => m.room], ['Next QA', (m) => m.nextDueDate],
  ['QA status', (m) => m.dueStatus], ['Status', (m) => EQUIPMENT_STATUS[m.status] || m.status]
];

const inputOf = (name, label, value, type = 'text', options = null) => ({ name, label, type, value, options });
/** Hospital fields shown on each machine row. A save changes the hospital, so every row of it shows the change. */
const CLIENT_EDITS = {
  hospital: { label: 'Client name', inputs: [inputOf('name', 'Client name', (m) => m.clientName)], save: (m, v) => saveClient(m.clientId, (b) => { b.name = v.name; }) },
  address: {
    label: 'Address',
    inputs: [inputOf('address', 'Address', (m) => m.clientAddress), inputOf('district', 'District', (m) => m.clientDistrict),
      inputOf('state', 'State', (m) => m.clientState, 'text', Object.fromEntries(Object.values(STATES).map((s) => [s, s]))),
      inputOf('pin', 'Pincode', (m) => m.clientPin)],
    save: (m, v) => saveClient(m.clientId, (b) => { b.address = v.address || null; b.district = v.district || null; b.state = v.state; b.pin = v.pin || null; })
  },
  licensee: { label: 'Licensee', inputs: [inputOf('v', 'Licensee', (m) => m.rsoName)], save: (m, v) => saveClient(m.clientId, (b) => { b.rsoName = v.v || null; }) },
  contact: {
    label: 'Contact',
    inputs: [inputOf('phone', 'Reg. mobile no.', (m) => m.clientPhone, 'tel'), inputOf('email', 'Reg. mail ID', (m) => m.clientEmail, 'email')],
    save: (m, v) => saveClient(m.clientId, (b) => { b.phone = v.phone || null; b.email = v.email || null; })
  },
  elora: { label: 'Ins. eLORA no.', inputs: [inputOf('v', 'Ins. eLORA no.', (m) => m.eloraInstituteId)], save: (m, v) => saveClient(m.clientId, (b) => { b.eloraInstituteId = v.v || null; }) }
};
/** Machine fields shown in the register. */
const MACHINE_EDITS = {
  serial: { label: 'Serial no.', inputs: [inputOf('v', 'Serial no.', (m) => m.serialNo)], save: (m, v) => saveMachine(m.id, (b) => { b.serialNo = v.v; }) }
};

/**
 * The register: one row per machine, in client ID order, with its hospital's columns from the eLORA sheet, then the machine.
 * The hospital opens the client page, the serial number the machine page. A pen on a cell edits it in place.
 */
function registerTable(items) {
  // The last column holds the row's Actions (edit, delete) for those who may change machines. Start QA is on the
  // machine's own page.
  const edit = can.editEquipment();
  const actions = (m, i) => rowActions(m.serialNo, i, [
    ...(m.status === 'DECOMMISSIONED' ? [] : [{ icon: 'edit', label: 'Edit', href: `#equipment-register/${m.id}/edit` }]),
    { icon: 'delete', label: 'Delete' }]);
  return table(['<input type="checkbox" data-all aria-label="Select all">', 'Client name', 'Address', 'Licensee', 'Contact',
    'Ins. eLORA no.', 'Machine', 'Serial no.', 'Next QA', ...(edit ? ['Actions'] : [])], items.map((m, i) => `<tr>
    <td class="pick"><input type="checkbox" data-pick="${m.id}" aria-label="Select ${esc(m.serialNo)}"></td>    <td data-edit="hospital" data-row="${i}">${hospitalLink(m)}</td>
    <td class="addr" data-edit="address" data-row="${i}">${esc(address(m) || '–')}</td>
    <td data-edit="licensee" data-row="${i}">${esc(m.rsoName || '–')}</td>
    <td class="nw" data-edit="contact" data-row="${i}">${m.clientPhone || m.clientEmail ? `${telLink(m.clientPhone)}<small>${mailLink(m.clientEmail)}</small>` : '–'}</td>
    <td class="nw" data-edit="elora" data-row="${i}">${esc(m.eloraInstituteId || '–')}</td>
    <td>${modality(m.modality)}</td>
    <td class="nw" data-edit="serial" data-row="${i}"><a href="#equipment-register/${m.id}"><b>${esc(m.serialNo)}</b></a><small>${esc(makeModel(m) || '')}</small></td>
    <td class="nw">${fmtDate(m.nextDueDate)} ${dueBadge(m)}${m.status === 'UNDER_REPAIR' ? ' ' + badge('Under repair', 'amber') : ''}</td>
    ${edit ? `<td class="act-cell">${actions(m, i)}</td>` : ''}</tr>`));
}

/** Delete from the register's Actions: typed confirmation, then the list is drawn again. */
function deleteMachine(m, done) {
  confirmDelete({
    title: `Delete ${m.serialNo}`, what: 'machine', word: m.serialNo, url: `/api/equipment/${m.id}/delete`, done,
    note: 'This deletes a machine added by mistake. It can\'t be undone. A machine that has been in a request or has history can\'t be deleted; decommission it instead.'
  });
}

/* ---------- Due tracking ---------- */

const TABS = { OVERDUE: 'Overdue', DUE_SOON: 'Due soon', NO_QA: 'No QA' };

function duePage(box, q) {
  const month = q.get('month') || '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day')) ? q.get('day') : '';
  const tab = Object.hasOwn(TABS, q.get('tab')) ? q.get('tab') : 'OVERDUE';
  const state = { bucket: day || month ? '' : tab, month, day, modality: q.get('modality') || '', page: 1 };
  box.innerHTML = pageHead('Due tracking', (can.exportClients() ? '<button class="btn" data-export-picked disabled>Export selected (0)</button>' : '') +
    (can.editRequests() ? '<button class="btn pri" data-create disabled>Create requests (0)</button>' : '')) +
    `<div class="due-top"><div data-sky></div><div data-bundles></div></div><div class="tabs" role="tablist"></div>
    <div class="filters"><select data-f="modality" aria-label="Modality">${options(MODALITIES, state.modality, 'All modalities')}</select></div><div data-list></div>`;
  const bar = $('.tabs', box);
  // The tab counts follow the modality filter, like the list under them.
  const tabs = () => load(bar, async () => {
    const d = await get('/api/equipment/due-months' + query({ modality: state.modality }));
    const counts = { OVERDUE: d.overdue, DUE_SOON: d.dueSoon, NO_QA: d.noQa };
    bar.innerHTML = Object.entries(TABS).map(([k, l]) => `<a role="tab" class="${state.bucket === k ? 'on' : ''}" aria-selected="${state.bucket === k}" href="#equipment-register/due${query({ tab: k, modality: state.modality })}">${l} <span class="count">${counts[k]}</span></a>`).join('') +
      (month ? `<a role="tab" class="on" aria-selected="true" href="#equipment-register/due?tab=${tab}">${esc(fmtMonth(month))} ${icon('close')}</a>` : '') +
      (day ? `<a role="tab" class="on" aria-selected="true" href="#equipment-register/due?tab=${tab}">Due ${esc(dayLabel(day))} ${icon('close')}</a>` : '');
  }, 1);

  const sky = dueSkyline($('[data-sky]', box), state, {
    onPick: (date) => go('equipment-register/due' + query({ tab, day: date, modality: state.modality })),
    onMount: () => { if (day || month) bar.scrollIntoView({ behavior: 'smooth' }); }
  });

  // The bundles are an extra; the page works without them.
  get('/api/equipment/bundles?days=30').then(({ items }) => {
    if (!items.length || !box.isConnected) return;
    const b = $('[data-bundles]', box);
    b.innerHTML = `<details class="note blue" ${items.length <= 3 ? 'open' : ''}><summary><b>${icon('spark')}Bundle into one visit</b> · ${plural(items.length, 'client')} with 2 or more machines due within 30 days</summary>${bundleCards(items)}</details>`;
    wireBundles(b, items);
  }).catch((error) => toast(error.message, 'bad'));

  const create = $('[data-create]', box);
  const exporter = $('[data-export-picked]', box);
  const count = create ? countButton(create, 'Create requests') : () => {};
  const countOut = exporter ? countButton(exporter, 'Export selected') : () => {};
  let chosen = [];
  let picked = [];
  // A machine already waiting for QA can still be ticked to export; Create requests leaves it out.
  const requestable = (m) => !(m.openServices || '').includes('QA_TEST=');
  filterList(box, {
    state,
    url: '/api/equipment/due',
    changed: () => { count([]); countOut([]); sky(); tabs(); },
    draw: (list, r) => {
      if (!r.items.length) {
        list.innerHTML = empty('Nothing due here');
        return;
      }
      list.innerHTML = machineTable(r.items, { pick: create || exporter ? (m) => exporter || requestable(m) : null }) + pager(r, 'machine');
      if (create || exporter) {
        wirePicks(list, (ids) => {
          picked = r.items.filter((m) => ids.includes(m.id));
          chosen = picked.filter(requestable).map((m) => m.id);
          count(chosen);
          countOut(ids);
        });
      }
    }
  });
  if (create) create.addEventListener('click', () => createRequests(create, chosen));
  if (exporter) exporter.addEventListener('click', () => download('becq-due-tracking', MACHINE_CSV, picked));
}

/** Mounts the skyline on the first call; later calls reload it for the chosen modality and keep its view and angle. */
function dueSkyline(box, state, { onPick, onMount }) {
  let widget = null;
  let asked = 0;
  return async () => {
    const mine = ++asked;
    let d;
    try { d = await get('/api/equipment/due-days' + query({ modality: state.modality })); } catch (error) { toast(error.message, 'bad'); return; }
    if (mine !== asked || !box.isConnected) return;
    const content = {
      start: d.today,
      data: d.days.map(({ date, count, clients }) => {
        const names = clients.split('|');
        return { date, count, detail: names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '') };
      }),
      stats: skylineStats(d)
    };
    if (widget) widget.update(content);
    else {
      widget = mountSkyline(box, { ...content, maxHeight: 500, onPick });
      onMount();
    }
  };
}

function skylineStats({ today: start, days, overdue, noQa }) {
  const short = (iso) => fmtDate(iso).split(' ').slice(0, 2).join(' ');
  const machines = (n) => n === 1 ? 'machine' : 'machines';
  const weeks = new Map();
  for (const { date, count } of days) {
    const ms = dayMs(date);
    const monday = new Date(ms - (new Date(ms).getUTCDay() + 6) % 7 * 86400000).toISOString().slice(0, 10);
    weeks.set(monday, (weeks.get(monday) || 0) + count);
  }
  const total = days.reduce((n, d) => n + d.count, 0);
  const day = days.reduce((best, d) => d.count > best.count ? d : best, { count: 0 });
  const [monday, week] = [...weeks].reduce((best, w) => w[1] > best[1] ? w : best, ['', 0]);
  return [
    { label: 'Due in next 12 months', value: total, unit: machines(total), sub: `from today, ${short(start)}` },
    { label: 'Busiest day', value: day.count, unit: machines(day.count), sub: day.date ? dayLabel(day.date) : '–' },
    { label: 'Busiest week', value: week, unit: machines(week), sub: monday ? `week of ${short(monday)}` : '–' },
    { label: 'Overdue now', value: overdue, unit: machines(overdue), sub: noQa ? `+ ${noQa} with no QA on record` : 'needs a visit first', tone: overdue ? 'red' : '' }
  ];
}

/* ---------- Form ---------- */

function formPage(box, machine, client, months) {
  if (!allowed(box, can.editEquipment(), 'change machines')) return;
  if (machine && machine.status === 'DECOMMISSIONED') { box.innerHTML = empty('This machine is decommissioned. Put it back in service first.', `<a class="btn" href="#equipment-register/${machine.id}">Back</a>`); return; }
  const m = machine || { aerbStatus: 'NOT_YET_APPLIED', status: 'IN_SERVICE', qaFrequencyMonths: months };
  const back = machine ? `#equipment-register/${machine.id}` : client ? `#client-dashboard/${client.id}` : '#equipment-register';
  const num = (name, label) => field(name, label, input(name, m[name], 'type="number" min="0.01" step="any" inputmode="decimal"'));
  box.innerHTML = studioForm(`
    <fieldset><legend>Machine</legend>
      ${field('clientId', 'Client', '<div data-client></div>', { wide: true, required: true })}
      ${field('modality', 'Modality', select('modality', options(MODALITIES, m.modality, 'Choose…')), { required: true })}
      ${field('serialNo', 'Serial number', input('serialNo', m.serialNo, 'maxlength="60" autocomplete="off" spellcheck="false"'), { required: true })}
      ${field('make', 'Make', input('make', m.make, 'maxlength="80"'))}
      ${field('model', 'Model', input('model', m.model, 'maxlength="80"'))}
      ${field('room', 'Location', input('room', m.room, 'maxlength="80"'))}
      ${field('installationDate', 'Installation date', input('installationDate', m.installationDate, `type="date" max="${today()}"`))}
      ${field('tubeSerial', 'Tube serial', input('tubeSerial', m.tubeSerial, 'maxlength="60"'))}
      ${num('maxKvp', 'Max kVp')}${num('maxMa', 'Max mA')}${num('maxMas', 'Max mAs')}${num('ratedContinuousMa', 'Rated continuous mA')}
      ${field('status', 'Status', select('status', options({ IN_SERVICE: 'In service', UNDER_REPAIR: 'Under repair' }, m.status)))}
    </fieldset>
    <fieldset><legend>AERB</legend>
      ${field('aerbStatus', 'AERB status', select('aerbStatus', options(AERB, m.aerbStatus)))}
      ${field('licenceRegNo', 'Licence / registration no.', input('licenceRegNo', m.licenceRegNo, 'maxlength="60"'), { required: true })}
      ${field('aerbEquipmentId', 'AERB equipment ID', input('aerbEquipmentId', m.aerbEquipmentId, 'maxlength="60"'))}
    </fieldset>
    <fieldset><legend>QA</legend>
      ${field('lastQaDate', 'Last QA date', input('lastQaDate', m.lastQaDate, `type="date" max="${today()}" ${machine ? 'disabled' : ''}`), { hint: machine ? 'Only an authorised QA report changes this' : 'From old records. Leave empty if never tested' })}
      ${field('qaFrequencyMonths', 'QA every (months)', input('qaFrequencyMonths', m.qaFrequencyMonths, 'type="number" min="1" max="60" step="1"'))}
      <div class="f"><label>Next due</label><div class="computed" data-next aria-live="polite"></div></div>
    </fieldset>`, machine ? 'Save changes' : 'Save machine', back);

  const form = $('form', box);
  const el = form.elements;
  let clientId = machine ? machine.clientId : client ? client.id : null;
  clientPicker($('[data-client]', form), {
    preset: machine ? { id: machine.clientId, name: machine.clientName, city: machine.clientCity } : client,
    locked: !!machine,
    onPick: (c) => { clientId = c ? c.id : null; shown = c; refresh(); }
  });

  const due = () => {
    const date = nextDue(el.lastQaDate.value, Number(el.qaFrequencyMonths.value));
    const next = $('[data-next]', form);
    next.textContent = date ? fmtDate(date) : 'No QA on record';
    next.classList.toggle('none', !date);
  };
  const licenceBox = $('[data-field="licenceRegNo"]', form);
  const licence = () => { licenceBox.hidden = !['REGISTRATION', 'LICENCE'].includes(el.aerbStatus.value); };
  const tube = () => {
    const changed = machine && el.tubeSerial.value.trim() !== (machine.tubeSerial || '');
    $('[data-field="tubeSerial"] .hint', form).textContent = changed ? `Saved as a tube change${machine.tubeSerial ? ` from ${machine.tubeSerial}` : ''}` : '';
  };
  form.addEventListener('input', () => { due(); licence(); tube(); });
  form.addEventListener('change', () => { due(); licence(); });
  due();
  licence();

  let shown = machine ? { name: machine.clientName, city: machine.clientCity } : client;
  const refresh = studio(box, {
    eyebrow: 'Equipment Register',
    title: machine ? `Edit ${machine.serialNo}` : 'New machine',
    back,
    preview: () => {
      const last = el.lastQaDate.value;
      const next = nextDue(last, Number(el.qaFrequencyMonths.value));
      return `<div class="pv-head">${el.modality.value ? modality(el.modality.value) : '<span class="pv-sub">Choose a modality</span>'}</div>
        <b class="pv-name">${esc(el.serialNo.value.trim() || 'Serial number')}</b><span class="pv-sub">${esc(joined([el.make.value.trim(), el.model.value.trim()], ' ') || 'Make and model')}</span>
        <div class="pv-track"><div><small>Last QA</small><b>${last ? fmtDate(last) : 'Never'}</b></div><i></i><div><small>Next due</small><b class="${next && next < today() ? 'late' : ''}">${next ? fmtDate(next) : '–'}</b></div></div>
        ${previewLines([['Client', shown && shown.name], ['Location', el.room.value.trim()], ['AERB', AERB[el.aerbStatus.value]], ['Licence / registration', licenceBox.hidden ? '–' : el.licenceRegNo.value.trim()], ['Tube', el.tubeSerial.value.trim()]])}
        ${machine ? `<div class="pv-qr">${qrSvg(machineScan(machine.id))}<small>Its QR shows these details as soon as you save</small></div>` : '<small class="pv-sub">Its QR code is ready as soon as you save</small>'}`;
    }
  });

  onSave(form, {
    path: 'equipment-register',
    save: async (values) => {
      if (!/^\d*$/.test(values.qaFrequencyMonths || '')) refuse('qaFrequencyMonths', 'QA frequency must be a whole number of months');
      const body = { ...values, clientId };
      if (licenceBox.hidden) body.licenceRegNo = null;
      if (machine) body.siteId = machine.siteId;
      return machine ? put(`/api/equipment/${machine.id}`, body) : post('/api/equipment', body);
    },
    done: () => machine ? 'Changes saved' : 'Machine added'
  });
}

/* ---------- Machine page ---------- */

/**
 * A hospital as the Equipment Register shows it (from its card): its details and its machines, with their icons. A
 * machine opens the machine page; nothing here leads away to the Client Dashboard.
 */
/* The hospital's details as three cards: where it is, who to call, and its registration numbers. */
const HC_ICONS = {
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  id: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16.5a3.4 3.4 0 0 1 6.4 0M15 10h3M15 13.5h3"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>'
};
const hcIcon = (name) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HC_ICONS[name]}</svg>`;
const notAdded = '<span class="hc-none">Not added</span>';
const hcTel = (phone) => phone ? `<a class="hc-pill" href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${hcIcon('phone')}${esc(phone)}</a>` : '';
const hcMail = (email) => email ? `<a class="hc-pill" href="mailto:${esc(email)}">${hcIcon('mail')}${esc(email)}</a>` : '';

function hospitalCards(c, primary) {
  const street = joined([c.address], ', ');
  const area = joined([c.city, c.district !== c.city && c.district, c.state], ', ');
  const row = (label, value, mono) => `<div><dt>${label}</dt><dd${mono && value ? ' class="mono"' : ''}>${value ? esc(value) : notAdded}</dd></div>`;
  return `<div class="hosp-cards">
    <section class="hosp-card">
      <header><i class="hc-ico">${hcIcon('pin')}</i>Address</header>
      ${street ? `<p class="hc-big">${esc(street)}</p>` : ''}<p class="${street ? 'hc-sub' : 'hc-big'}">${esc(area) || notAdded}</p>
      ${c.pin ? `<span class="hc-tag">PIN ${esc(c.pin)}</span>` : ''}
    </section>
    <section class="hosp-card">
      <header><i class="hc-ico">${hcIcon('person')}</i>Contact</header>
      ${primary ? `<div class="hc-person"><span class="hc-av" aria-hidden="true">${esc(initials(primary.name))}</span>
        <div><b>${esc(primary.name)}</b>${primary.designation ? `<small>${esc(primary.designation)}</small>` : ''}</div></div>
        <div class="hc-acts">${hcTel(primary.phone)}${hcMail(primary.email)}</div>` : `<p class="hc-big">${notAdded}</p>`}
      <dl class="hc-list"><div><dt>Licensee (RSO)</dt><dd>${rsoOf(c) ? esc(rsoOf(c)) : notAdded}</dd></div></dl>
    </section>
    <section class="hosp-card">
      <header><i class="hc-ico">${hcIcon('id')}</i>Registration</header>
      <dl class="hc-list">${row('Ins. eLORA ID', c.eloraInstituteId, true)}${row('GSTIN', c.gstin, true)}
        <div><dt>Registered mobile</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>` : notAdded}</dd></div>
        <div><dt>Registered email</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : notAdded}</dd></div></dl>
    </section>
  </div>`;
}

async function hospitalPage(box, id) {
  const [c, machines] = await Promise.all([get(`/api/clients/${encodeURIComponent(id)}`), get(`/api/equipment?clientId=${encodeURIComponent(id)}`)]);
  const primary = primaryContact(c);
  const live = machines.items.filter((m) => m.status !== 'DECOMMISSIONED').length;
  const edit = can.editEquipment();
  box.innerHTML = pageHead(`${esc(c.name)}${c.active ? '' : ' ' + badge('Inactive')}`,
    edit && c.active ? `<a class="btn pri" href="#equipment-register/new?client=${c.id}">+ Add machine</a>` : '',
    `${esc(CLIENT_TYPES[c.type])} · ${esc(joined([c.city, c.state], ', '))}`) +
    hospitalCards(c, primary) +
    `<div class="hosp-mh"><h3>Machines · ${plural(live, 'unit')}${machines.items.length > live ? ` (${machines.items.length - live} decommissioned)` : ''}</h3>
    ${machines.items.length && can.exportClients() ? '<button class="btn sm" data-export-picked disabled>Export selected (0)</button>' : ''}</div>
    ${machines.items.length ? `<div class="wide-list" data-machines>${machineTable(machines.items, { client: false, pick: () => true, actions: edit ? (m, i) => rowActions(m.serialNo, i, [
      ...(m.status === 'DECOMMISSIONED' ? [] : [{ icon: 'edit', label: 'Edit', href: `#equipment-register/${m.id}/edit` }]),
      { icon: 'delete', label: 'Delete' }]) : null })}</div>` : empty('No machines yet',
      edit && c.active ? `<a class="btn pri" href="#equipment-register/new?client=${c.id}">Add the first machine</a>` : '')}`;
  const exporter = $('[data-export-picked]', box);
  if (machines.items.length) {
    const countOut = exporter ? countButton(exporter, 'Export selected') : () => {};
    let picked = [];
    wirePicks($('[data-machines]', box), (ids) => { picked = machines.items.filter((m) => ids.includes(m.id)); countOut(ids); });
    if (exporter) exporter.addEventListener('click', () => download(`becq-machines-${c.clientCode || c.id}`, MACHINE_CSV, picked));
  }
  if (edit && machines.items.length) {
    wireRowActions($('[data-machines]', box), (i) => deleteMachine(machines.items[i], () => load(box, () => hospitalPage(box, id))));
  }
}

async function machinePage(box, id) {
  const m = await get(`/api/equipment/${encodeURIComponent(id)}`);
  const history = await get(`/api/equipment/${m.id}/history`);
  const out = m.status === 'DECOMMISSIONED';
  const requestable = !out && m.clientActive && !m.openRequestId && can.editRequests();
  box.innerHTML = pageHead(`${esc(MODALITIES[m.modality])} · ${esc(m.serialNo)} ${dueBadge(m)}`, [
    startQa(m),
    requestable ? `<a class="btn" href="#service/new?client=${m.clientId}&equipment=${m.id}">+ New request</a>` : '',
    can.editEquipment() && !out ? `<a class="btn" href="#equipment-register/${m.id}/edit">Edit</a>` : '',
    can.editEquipment() ? (out ? '<button class="btn pri" data-in>Put back in service</button>' : '<button class="btn" data-out>Decommission</button>') : ''
  ].join(''), `<a href="#equipment-register/hospital/${m.clientId}">${esc(m.clientName)}</a> · ${esc(m.clientCity)}${m.openRequestId ? ` · in request <a href="#service/${m.openRequestId}">${esc(m.openRequest)}</a>` : ''}`) +
    (out ? `<div class="note">Decommissioned on ${fmtDate(m.decommissionedOn)}: ${esc(m.decommissionReason)}</div>` : '') +
    `<div class="split"><div>${facts([['Make / model', makeModel(m)], ['Serial no.', m.serialNo], ['Tube serial', m.tubeSerial], ['Location', m.room], ['Site', m.siteName],
      ['Max kVp', m.maxKvp], ['Max mA', m.maxMa], ['Max mAs', m.maxMas], ['Rated continuous mA', m.ratedContinuousMa], ['Installed', fmtDate(m.installationDate)],
      ['AERB status', AERB[m.aerbStatus]], ['Licence / registration no.', m.licenceRegNo], ['AERB equipment ID', m.aerbEquipmentId], ['Client eLORA ID', m.eloraInstituteId],
      ['Last QA', fmtDate(m.lastQaDate)], ['QA every', plural(m.qaFrequencyMonths, 'month')], ['Next due', m.nextDueDate ? fmtDate(m.nextDueDate) : 'No QA on record'], ['Status', EQUIPMENT_STATUS[m.status]]])}</div>
    ${qrBox(machineScan(m.id), `#equipment-register/${m.id}/scan`, `<button class="btn" data-sticker>${icon('print')}Print sticker</button>`)}</div>
    <h3>QA history</h3>${history.tests.length ? timeline(history.tests, (t) => fmtDate(t.reportDate || t.requestDate), testText) : empty('No QA report or visit recorded in the app yet')}
    <h3>Tube changes</h3>${history.tubes.length ? timeline(history.tubes, (t) => fmtDate(t.changedOn), tubeText) : empty('No tube changes recorded')}`;

  onClick(box, '[data-sticker]', () => printStickers([m]));
  const reload = () => { if (box.isConnected) load(box, () => machinePage(box, id)); };
  onClick(box, '[data-out]', () => modal({
    title: `Decommission ${m.serialNo}`, submit: 'Decommission', danger: true,
    body: (m.openRequestId ? warning(`Still in ${m.openRequest}. It will be marked "Not tested" there.`) : '') + reasonField(300) + field('date', 'Date', input('date', today(), `type="date" max="${today()}"`), { required: true }),
    onSubmit: ({ reason, date }) => {
      requireReason(reason, 5);
      if (!date) refuse('date', 'Date is required');
      if (date > today()) refuse('date', "Date can't be in the future");
      undoToast(`${m.serialNo} decommissioned`, async (how) => {
        await post(`/api/equipment/${m.id}/decommission`, { reason, date }, how);
        reload();
      });
    }
  }));
  onClick(box, '[data-in]', (button) => busy(button, async () => {
    await post(`/api/equipment/${m.id}/recommission`);
    toast(`${m.serialNo} is back in service`);
    reload();
  }));
}

const testText = (t) => `<a href="#service/${t.requestId}">${esc(t.requestNo)}</a> · ${esc(SERVICE_TYPES[t.serviceType])} ${itemBadge(t.itemStatus)} ${esc(joined([t.ulrNo && `ULR ${t.ulrNo}`, t.notTestedReason, t.engineer]))}`;
const tubeText = (t) => `${esc(t.oldTubeSerial || 'none')} → <b>${esc(t.newTubeSerial || 'none')}</b>${t.changedBy ? ` · ${esc(t.changedBy)}` : ''}`;

/* ---------- Import ---------- */

const SAMPLE = `Client\tModality\tSerial No\tMake\tModel\tAERB status\tLicence No\tLocation\tLast QA date
CL-0001\tC-Arm\tSAMPLE-001\tSiemens\tCios\tNot yet applied\t\tOT 1\t22/11/2025
CL-0001\tDental X-ray\tSAMPLE-002\tSatelec\tX-Mind\tRegistration\tTN/REG/0001\tChair 2\t22 Nov 2025
CL-0001\tUltrasound\tSAMPLE-003\tGE\tLogiq\t\t\tRoom 3\t`;


/**
 * Machines from Excel, any layout: the columns are matched to our fields, Check runs every row through the machine
 * form's own rules without saving, and machines that are already registered can be skipped or updated.
 */
function importPage(box) {
  if (!allowed(box, can.editEquipment(), 'import machines')) return;
  importWizard(box, {
    kind: 'equipment', title: 'Import machines', back: '#equipment-register', noun: 'machine', endpoint: '/api/equipment/import',
    fields: EQUIPMENT_IMPORT_FIELDS, sample: SAMPLE, done: { href: '#equipment-register', label: 'Open the register' },
    hint: 'Upload any machine list from Excel. Its columns can have any names and be in any order; you match them in the next step. The client must already be registered (its code or exact name).',
    columns: [['Modality', (r) => (r.modality ? modality(r.modality) : '–')], ['Serial no.', (r) => esc(r.serialNo || '–')]]
  });
}
