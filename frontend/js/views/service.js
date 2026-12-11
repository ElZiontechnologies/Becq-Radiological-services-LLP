/* Service: request list and board, new request, and the request page with its job card. */
import {
  $, $$, MODALITIES, REQUEST_STATUS, SERVICE_TYPES, ITEM_STATUS, api, badge, busy, can, dueBadge, empty, esc, facts, field, fmtDate,
  fmtTime, formValues, get, icon, input, itemBadge, modal, modality, onClick, options, pageHead, pager, plural, post, printHtml, query, reasonField,
  requireReason, searchBox, select, statusBadge, stuckBadge, table, textarea, timeline, toast, today
} from '../core.js';
import { addressOf, clientLink, dueList, isOpen, joined, makeModel, needsQa, urgentBadge } from '../domain.js';
import { PICK_ALL, allowed, clientPicker, exportPicks, filterList, load, pickCell, startQa } from './shared.js';
import { onSave, studio, studioForm } from './studio.js';
import { download, fetchAll, listTools, resizableColumns, wireListTools } from './datatable.js';
import { importOverlay, importWizard } from './importer.js';
import { ULR_IMPORT_FIELDS } from '../import-fields.js';

export function servicePage(box, { params, query: q }) {
  const [id] = params;
  if (id === 'new') return load(box, () => newPage(box, q));
  if (id === 'import') return importPage(box);
  if (id) return load(box, () => requestPage(box, id));
  return listPage(box, q);
}

/** "open for 5 d": amber after 3 days, red when stuck. Closed requests show nothing. */
const age = (r) => isOpen(r) ? badge(`open for ${r.daysOpen} d`, r.stuck ? 'red' : r.daysOpen > 3 ? 'amber' : 'grey') : '';
const stuck = (r) => r.stuck ? stuckBadge() : '';

/* ---------- List and board ---------- */

function listPage(box, q) {
  const board = q.get('view') === 'board';
  // The board asks for open requests and those completed in the last 30 days; the list comes in pages.
  const state = board ? { q: q.get('q') || '', board: 'true' }
    : { q: q.get('q') || '', status: q.get('status') || '', from: q.get('from') || '', to: q.get('to') || '', page: Number(q.get('page')) || 1 };
  box.innerHTML = pageHead('ULR', `<div class="toggle icons" role="group" aria-label="View"><a class="${board ? '' : 'on'}" href="#service" aria-label="List" title="List" ${board ? '' : 'aria-current="page"'}>${icon('table')}</a><a class="${board ? 'on' : ''}" href="#service?view=board" aria-label="Board" title="Board" ${board ? 'aria-current="page"' : ''}>${icon('board')}</a></div>
    ${can.editRequests() ? '<a class="btn pri" href="#service/new" data-new>+ New request</a>' : ''}`) +
    `<div class="filters">${searchBox(board ? 'Search request no., ULR no. or client  ( / )' : 'Search SRF no., ULR no., client or serial no.  ( / )', state.q)}
      ${board ? '' : `<select data-f="status" aria-label="Status">${options(REQUEST_STATUS, state.status, 'Any status')}</select>
      <label class="inline">From <input type="date" data-f="from" value="${esc(state.from)}"></label><label class="inline">To <input type="date" data-f="to" value="${esc(state.to)}"></label>
      ${listTools(can.exportClients(), { importHref: canImportUlr() ? '#service/import' : '' })}`}</div><div data-list></div>`;
  const picks = board ? null : exportPicks($('.filters', box));
  filterList(box, {
    state,
    path: 'service',
    url: board ? '/api/requests' : '/api/requests/items',
    address: () => ({ view: board ? 'board' : '', ...state, board: '', page: state.page > 1 ? state.page : '' }),
    changed: () => picks?.clear(),
    draw: board ? drawBoard : (list, r) => { drawList(list, r); picks.wire(list, r.items); }
  });
  if (!board) {
    wireListTools($('.filters', box), {
      exportAs: async () => download('becq-ulr-register', ULR_CSV,
        picks.rows.length ? picks.rows : await fetchAll('/api/requests/items', { ...state, page: '' })),
      // Upload from Excel floats over the register; Done draws the register again with the new rows.
      importWith: (from) => importOverlay(IMPORT, { from, onDone: () => dispatchEvent(new HashChangeEvent('hashchange')) })
    });
  }
}

/* ---------- Import ---------- */

/** A ULR row can register its client and machine as well, so it takes all three rights (in practice an admin). */
const canImportUlr = () => can.editRequests() && can.editClients() && can.editEquipment();

const ULR_SAMPLE = 'SRF NO\tREQUEST DATE\tINSTITUTE NAME\tADRESS\tDISTRICT\tSTATE\tPIN CODE\tULR NO\tEQUIPMENT DETAILS\tMODEL\tSERIAL NUMBER\tQA TEST DONE DATE\tRECALIBRATION DATE\n' +
  'SRF-SAMPLE-01\t01/10/2025\tSample ULR Hospital\t5, Main Road\tSalem\tTamil Nadu\t636007\tTC0000-25-SAMPLE1\tMobile X-ray\tSample Model\tSN-SAMPLE-01\t05/10/2025\t04/10/2027\n' +
  'SRF-SAMPLE-01\t01/10/2025\tSample ULR Hospital\t5, Main Road\tSalem\tTamil Nadu\t636007\t\tC-Arm\tSample C-Arm\tSN-SAMPLE-02\t\t';

/**
 * The ULR register from Excel, any layout: each row is one machine on a request (SRF). Its client and machine are
 * registered when new; with a ULR number the row is a report issued, without one the machine waits for QA.
 */
const IMPORT = {
  kind: 'ulr', title: 'Import ULR register', back: '#service', noun: 'ULR row', endpoint: '/api/requests/import',
  fields: ULR_IMPORT_FIELDS, sample: ULR_SAMPLE, done: { href: '#service', label: 'Open the ULR register' },
  hint: 'Upload your ULR sheet. New institutes and machines are registered too.',
  columns: [
    ['SRF / ULR', (r) => `${esc(r.srf || 'New SRF')}<small>${esc(r.ulrNo || 'Report pending')}</small>`],
    ['Institute', (r) => `${esc(r.clientName || '–')}${r.newClient ? '<small>New client</small>' : ''}`],
    ['Serial no.', (r) => `${esc(r.serialNo || '–')}${r.newMachine ? '<small>New machine</small>' : ''}`]
  ]
};

/** The import as a page of its own: only for an old link to #service/import (the list opens it over itself). */
function importPage(box) {
  if (!allowed(box, canImportUlr(), 'import the ULR register')) return;
  importWizard(box, IMPORT);
}

/** Reminder of a register row (worked out by the server): its words and badge colour. */
const REMINDER = {
  OVERDUE: ['Overdue', 'red'], DUE_SOON: ['Due soon', 'amber'], VALID: ['Valid', 'green'], FAILED: ['QA failed', 'red'],
  PENDING: ['Report pending', 'grey'], NOT_TESTED: ['Not tested', 'grey'], CANCELLED: ['Cancelled', 'grey'], ISSUED: ['Report issued', 'grey'],
  RETESTED: ['Re-tested since', 'grey'], DECOMMISSIONED: ['Decommissioned', 'grey'], NO_DATE: ['No due date', 'grey']
};

/* ---------- Reminder by WhatsApp or mail: opens WhatsApp / the mail app with the message written; nothing is sent from here ---------- */
const WA_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3a2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1 2.7 11.5 11.5 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';
const MAIL_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>';

/** An Indian mobile as WhatsApp wants it: country code and digits only (98430 12345 → 919843012345). */
export const waNumber = (phone) => {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : '';
};

/** The reminder for one ULR row, in plain words. */
export function reminderText(x) {
  const machine = `${MODALITIES[x.modality] || 'machine'} (S/N ${x.serialNo})`;
  const date = x.recalibrationDate ? fmtDate(x.recalibrationDate) : '';
  const line = !date ? `This is a reminder about the QA test of your ${machine}, request ${x.requestNo}.`
    : x.reminder === 'OVERDUE' ? `The QA test of your ${machine} was due on ${date}. Please let us know a convenient date to carry it out.`
      : `The QA test of your ${machine} is due on ${date}. Please let us know a convenient date to carry it out.`;
  return [`Dear ${x.contactName || x.clientName},`, '', line, ...(x.ulrNo ? [`Last report: ${x.ulrNo}`] : []), '',
    'Regards,', 'BECQ Radiological Services LLP'].join('\n');
}

/** WhatsApp and mail buttons that open the reminder written out; greyed when the client has no number or mail. Renewal Reminder uses them too. */
export const remindLinks = (x) => {
  const wa = waNumber(x.contactPhone);
  const text = reminderText(x);
  const subject = `QA test reminder – ${MODALITIES[x.modality] || 'machine'} S/N ${x.serialNo}`;
  const off = (cls, ic, why) => `<span class="ulr-rm ${cls} off" title="${why}" aria-label="${why}">${ic}</span>`;
  return `<span class="ulr-remind">${wa
    ? `<a class="ulr-rm wa" href="https://wa.me/${wa}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener" title="WhatsApp reminder to ${esc(x.contactPhone)}" aria-label="WhatsApp reminder for ${esc(x.serialNo)}">${WA_ICON}</a>`
    : off('wa', WA_ICON, 'No mobile number on record')}${x.contactEmail
    ? `<a class="ulr-rm mail" href="mailto:${esc(x.contactEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}" title="Mail reminder to ${esc(x.contactEmail)}" aria-label="Mail reminder for ${esc(x.serialNo)}">${MAIL_ICON}</a>`
    : off('mail', MAIL_ICON, 'No email on record')}</span>`;
};
const qaReportText = (x) => x.itemStatus === 'REPORT_ISSUED' ? 'Done' : ITEM_STATUS[x.itemStatus];

/** The register's columns in a CSV, as the table shows them. */
const ULR_CSV = [
  ['SRF no.', (x) => x.requestNo], ['Request date', (x) => x.requestDate], ['Institute name', (x) => x.clientName], ['City', (x) => x.clientCity],
  ['State', (x) => x.clientState], ['ULR no.', (x) => x.ulrNo], ['QA report', qaReportText], ['QA report date', (x) => x.reportDate],
  ['Equipment', (x) => MODALITIES[x.modality]], ['Make / model', (x) => makeModel(x)], ['Serial no.', (x) => x.serialNo],
  ['QA test done date', (x) => x.testDate], ['QA result', (x) => x.qaResult], ['Recalibration date', (x) => x.recalibrationDate],
  ['Days left', (x) => x.daysLeft], ['Reminder', (x) => REMINDER[x.reminder][0]]
];

/** The ULR register: one row per machine on a request, as BECQ's sheet. Recalibration date = the next QA due. */
function drawList(list, r) {
  if (!r.items.length) { list.innerHTML = empty('No requests here'); return; }
  list.innerHTML = '<div class="wide-list">' + table([PICK_ALL, 'SRF no.', 'Request date', 'Institute name', 'Address', 'ULR no.', 'QA report', 'Equipment', 'QA test done', 'Recalibration date', 'Days left', 'Reminder'], r.items.map((x, i) => `<tr>
    ${pickCell(i, joined([x.requestNo, x.serialNo]))}<td class="nw"><a href="#service/${x.requestId}"><b>${esc(x.requestNo)}</b></a></td><td class="nw">${fmtDate(x.requestDate)}</td>
    <td>${clientLink(x)}</td>
    <td>${esc(joined([x.clientCity, x.clientState]) || '–')}</td>
    <td class="nw">${esc(x.ulrNo || '–')}</td>
    <td class="nw">${esc(qaReportText(x))}${x.reportDate ? `<small>${fmtDate(x.reportDate)}</small>` : ''}</td>
    <td><a href="#equipment-register/${x.equipmentId}">${esc(MODALITIES[x.modality])}</a><small>${esc(joined([makeModel(x), x.serialNo]))}</small></td>
    <td class="nw">${fmtDate(x.testDate)}${x.qaResult === 'FAIL' ? '<small>Failed</small>' : ''}</td>
    <td class="nw">${fmtDate(x.recalibrationDate)}</td>
    <td class="num">${x.daysLeft ?? '–'}</td>
    <td class="nw">${remindLinks(x)}</td></tr>`)) + '</div>' + pager(r, 'machine');
  resizableColumns(list, 'ulr-register');
}

/** Cards move only when their status changes, so there is no drag and drop. */
function drawBoard(list, r) {
  const columns = [['NEW', 'New'], ['SCHEDULED', 'Scheduled'], ['IN_PROGRESS', 'In progress'], ['COMPLETED', 'Completed · last 30 days']];
  list.innerHTML = `<div class="board">${columns.map(([status, title]) => {
    const cards = r.items.filter((x) => x.status === status);
    return `<section><h3>${title} <span class="count">${cards.length}</span></h3>${cards.map((x) => `<a class="card${x.priority === 'URGENT' ? ' urgent' : ''}" href="#service/${x.id}" data-client-id="${x.clientId}">
      <b>${esc(x.clientName)}</b><small>${esc(x.requestNo)} · ${plural(x.machines, 'machine')}</small>
      <progress max="${x.machines}" value="${x.machinesDone}" aria-label="${x.machinesDone} of ${x.machines} done"></progress>
      <span class="meta">${x.visitDate ? `Visit ${fmtDate(x.visitDate)}` : ''} ${age(x)} ${stuck(x)}</span></a>`).join('') || '<div class="none">None</div>'}</section>`;
  }).join('')}</div>`;
  $$('.card', list).forEach((card, i) => card.style.setProperty('--i', Math.min(i, 12)));
}

/* ---------- New request ---------- */

async function newPage(box, q) {
  if (!allowed(box, can.editRequests(), 'create requests')) return;
  let client = null;
  if (q.get('client')) {
    client = await get(`/api/clients/${encodeURIComponent(q.get('client'))}`);
    if (!client.active) { box.innerHTML = empty(`${client.name} is inactive`, `<a class="btn" href="#client-dashboard/${client.id}">Open client</a>`); return; }
  }
  const wanted = Number(q.get('equipment')) || null;
  const back = client ? `#client-dashboard/${client.id}` : '#service';
  box.innerHTML = studioForm(`
    <fieldset><legend>Request</legend>
      ${field('clientId', 'Client', '<div data-client></div>', { wide: true, required: true })}
      ${field('requestDate', 'Request date', input('requestDate', today(), `type="date" max="${today()}"`), { required: true })}
      ${field('priority', 'Priority', select('priority', options({ NORMAL: 'Normal', URGENT: 'Urgent' }, 'NORMAL')))}
      ${field('serviceType', 'Service', select('serviceType', options(SERVICE_TYPES, 'QA_TEST')))}
      ${field('notes', 'Notes', textarea('notes', '', 'rows="3" maxlength="2000"'), { wide: true })}
    </fieldset>
    <fieldset data-field="items"><legend>Machines</legend><div class="wide" data-machines></div><div class="err wide" role="alert"></div></fieldset>`, 'Save request', back);
  const form = $('form', box);
  const list = $('[data-machines]', form);
  const type = form.elements.serviceType;
  let machines = [];
  let asked = 0;

  const draw = () => {
    if (!client) { list.innerHTML = empty('Choose a client to see its machines'); return; }
    if (!machines.length) { list.innerHTML = empty('This client has no machines in service', `<a class="btn" href="#equipment-register/new?client=${client.id}">Add a machine</a>`); return; }
    const openIn = (m) => ((m.openServices || '').split(',').find((s) => s.startsWith(type.value + '=')) || '').split('=')[1];
    // A machine under repair can still be ticked by hand, but is not suggested.
    const tick = (m) => !openIn(m) && (wanted ? m.id === wanted : type.value === 'QA_TEST' && needsQa(m) && m.status === 'IN_SERVICE');
    // Ticks made by hand stay when the service type changes, if the machine can still be chosen.
    const kept = new Set($$('[data-machine]:checked', list).map((b) => Number(b.dataset.machine)));
    const on = (m) => tick(m) || (kept.has(m.id) && !openIn(m));
    const ticked = machines.filter(tick).length;
    list.innerHTML = (ticked && !wanted ? `<div class="note blue">${icon('spark')}${plural(ticked, 'machine')} due soon ${ticked === 1 ? 'is' : 'are'} ticked for you</div>` : '') +
      machines.map((m) => `<label class="machine${openIn(m) ? ' off' : ''}"><input type="checkbox" data-machine="${m.id}" ${on(m) ? 'checked' : ''} ${openIn(m) ? 'disabled' : ''}>
        ${modality(m.modality)}<b>${esc(m.serialNo)}</b><span>${esc(makeModel(m))}</span>${dueBadge(m)}${m.status === 'UNDER_REPAIR' ? badge('Under repair', 'amber') : ''}${openIn(m) ? `<small>Already in ${esc(openIn(m))}</small>` : ''}</label>`).join('');
  };
  const pick = async (c) => {
    const mine = ++asked;
    client = c;
    machines = [];
    if (!c) { draw(); return; }
    await load(list, async () => {
      const r = await get('/api/equipment' + query({ clientId: c.id }));
      if (mine !== asked) return;
      machines = r.items.filter((m) => m.status !== 'DECOMMISSIONED');
      draw();
    }, 3);
  };
  let refresh = () => {};
  clientPicker($('[data-client]', form), { preset: client, onPick: async (c) => { await pick(c); refresh(); } });
  type.addEventListener('change', draw);
  await pick(client);

  refresh = studio(box, {
    eyebrow: 'ULR',
    title: 'New request',
    back,
    preview: () => {
      const chosen = $$('[data-machine]:checked', list).map((b) => machines.find((m) => m.id === Number(b.dataset.machine))).filter(Boolean);
      const el = form.elements;
      return `<div class="pv-head"><span class="pv-mark">${chosen.length}</span>${urgentBadge({ priority: el.priority.value })}</div>
        <b class="pv-name">${esc(client ? client.name : 'Choose a client')}</b><span class="pv-sub">${plural(chosen.length, 'machine')} · ${esc(SERVICE_TYPES[el.serviceType.value])} · ${fmtDate(el.requestDate.value)}</span>
        ${dueList(chosen, 8, 'more') || '<small class="pv-sub">Tick the machines to visit</small>'}`;
    }
  });

  onSave(form, {
    path: 'service',
    save: ({ serviceType, ...values }) => {
      const items = $$('[data-machine]:checked', list).map((b) => ({ equipmentId: Number(b.dataset.machine), serviceType }));
      return post('/api/requests', { ...values, clientId: client ? client.id : null, items });
    },
    done: (saved) => `Request ${saved.requestNo} created`
  });
}

/* ---------- Request page ---------- */

/** The visit the Scheduler has booked for a request, or null (none, or a role that may not see it). */
async function visitInScheduler(requestId) {
  const r = await api(`/api/scheduler/requests/${encodeURIComponent(requestId)}/visit`);
  return r.ok && r.data ? r.data.visit : null;
}

/** The visit on the request (engineer assigned), else the date booked in the Scheduler, else that there is none. */
function visitFacts(r, booked, open) {
  if (r.visitDate) return facts([['Visit date', fmtDate(r.visitDate)], ['Engineer', r.engineer]]);
  if (booked) return facts([['Visit date', fmtDate(booked.visitDate)], ['Engineer', booked.engineer || 'To be assigned']]);
  return empty(open ? 'No visit booked yet' : 'No visit was booked');
}

async function requestPage(box, id) {
  const path = `/api/requests/${encodeURIComponent(id)}`;
  const [r, notes, activity] = await Promise.all([get(path), get(path + '/notes'), get(path + '/activity')]);
  const open = isOpen(r);
  // A visit the Scheduler has booked but not yet given an engineer is not on the request yet: read it from the Scheduler.
  const booked = !r.visitDate && open ? await visitInScheduler(r.id) : null;
  const edit = can.editRequests();
  const work = can.workRequests();
  box.innerHTML = pageHead(`${esc(r.requestNo)} ${statusBadge(r.status)} ${urgentBadge(r)} ${stuck(r)}`,
    `<button class="btn" data-job>${icon('print')}Job card</button>${edit && open && !r.items.some((i) => i.itemStatus === 'REPORT_ISSUED') ? '<button class="btn" data-cancel>Cancel request</button>' : ''}`,
    `<a href="#client-dashboard/${r.clientId}">${esc(r.clientName)}</a> · requested ${fmtDate(r.requestDate)}${r.createdBy ? ` by ${esc(r.createdBy)}` : ''} ${age(r)}`) +
    stepper(r) +
    (r.status === 'CANCELLED' ? `<div class="note">Cancelled: ${esc(r.cancelReason)}</div>` : '') +
    `<h3>Machines</h3>${table(['Modality', 'Serial no.', 'Location', 'Service', 'Status', 'ULR', ''], r.items.map((i) => {
      const pending = open && ['PENDING', 'IN_PROGRESS'].includes(i.itemStatus);
      return `<tr><td>${modality(i.modality)}</td><td><a href="#equipment-register/${i.equipmentId}"><b>${esc(i.serialNo)}</b></a><small>${esc(makeModel(i))}</small></td><td>${esc(i.room || '–')}</td><td>${esc(SERVICE_TYPES[i.serviceType])}</td>
        <td>${itemBadge(i.itemStatus)}${i.notTestedReason ? `<small>${esc(i.notTestedReason)}</small>` : ''}</td><td>${esc(i.ulrNo || '–')}${i.reportDate ? `<small>${fmtDate(i.reportDate)}</small>` : ''}</td>
        <td class="right">${pending ? startQa(i) : ''}${pending && work ? ` <button class="btn sm quiet grey" data-not-tested="${i.id}">Not tested</button>` : ''}</td></tr>`;
    }))}
    <div class="split even"><div><h3>Visit</h3>${visitFacts(r, booked, open)}<p class="sub">Booked in the Scheduler</p>
      ${r.notes ? `<h3>Request notes</h3><p class="pre">${esc(r.notes)}</p>` : ''}
      <h3>Notes</h3><div class="notes">${notes.items.map((n) => `<div><b>${esc(n.authorName)}</b> <time>${fmtTime(n.createdAt)}</time><p class="pre">${esc(n.body)}</p></div>`).join('') || '<p class="sub">No notes yet</p>'}</div>
      ${work ? `<form class="form note-form" novalidate>${field('body', 'Add a note', textarea('body', '', 'rows="2" maxlength="2000"'))}<button class="btn">Add note</button></form>` : ''}</div>
    <div><h3>Activity</h3>${activity.items.length ? timeline(activity.items, (a) => fmtTime(a.at), activityText) : empty('No activity recorded')}</div></div>`;

  const reload = () => load(box, () => requestPage(box, id));
  onClick(box, '[data-job]', () => printHtml(jobCard(r)));
  onClick(box, '[data-cancel]', () => modal({
    title: `Cancel ${r.requestNo}`, submit: 'Cancel request', danger: true,
    body: '<p class="sub">This can\'t be undone.</p>' + reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(path + '/cancel', { reason });
      toast(`${r.requestNo} cancelled`);
      reload();
    }
  }));
  onClick(box, '[data-not-tested]', (button) => modal({
    title: 'Mark as not tested', submit: 'Mark not tested',
    body: reasonField(500),
    onSubmit: async ({ reason }) => {
      await post(`${path}/items/${button.dataset.notTested}/not-tested`, { reason });
      reload();
    }
  }));
  const noteForm = $('.note-form', box);
  if (noteForm) noteForm.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('button', noteForm), async () => {
      await post(path + '/notes', formValues(noteForm));
      reload();
    }, noteForm);
  });
}

function stepper(r) {
  if (r.status === 'CANCELLED') return '';
  const steps = ['NEW', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED'];
  const at = steps.indexOf(r.status);
  return `<ol class="steps">${steps.map((s, i) => `<li class="${i <= at ? 'on' : ''}" ${i === at ? 'aria-current="step"' : ''}>${REQUEST_STATUS[s]}</li>`).join('')}</ol>`;
}

const activityText = (a) => `${actionText(a)}${a.by ? ` · ${esc(a.by)}` : ''}`;

function actionText(a) {
  switch (a.action) {
    case 'CREATE': return 'Request created';
    case 'STATUS': return `${esc(REQUEST_STATUS[a.from])} → <b>${esc(REQUEST_STATUS[a.to])}</b>`;
    case 'ITEM': return `Machine ${esc(a.serialNo)}: <b>${esc(ITEM_STATUS[a.to])}</b>`;
    case 'NOTE': return 'Note added';
    case 'RESCHEDULE': return `Visit moved from ${fmtDate(a.from)} to <b>${fmtDate(a.to)}</b>`;
    default: return esc(a.action);
  }
}

/* ---------- Job card (A4) ---------- */

const CHECKLIST = ['Reported to the contact person', 'Machine details match this card', 'Licence / registration copy seen', 'Survey meter and QA kit calibration valid',
  'Room, shielding and warning signs checked', 'Test readings recorded for every machine', 'QR stickers fixed', 'Client briefed before leaving'];

function jobCard(r) {
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v || '–')}</td></tr>`;
  return `<div class="job"><header><div><b>BECQ Radiological Service Provider LLP</b><span>Service job card</span></div><div class="job-no">${esc(r.requestNo)}${r.priority === 'URGENT' ? ' · URGENT' : ''}</div></header>
    <table class="job-info">${row('Client', `${r.clientName} (${r.clientCode})`)}${row('Address', addressOf(r))}
      ${row('Contact', joined([r.contactName, r.contactDesignation, r.contactPhone]) || r.clientPhone)}${row('eLORA ID', r.eloraInstituteId)}
      ${row('Request date', fmtDate(r.requestDate))}${row('Visit date', fmtDate(r.visitDate))}${row('Engineer', r.engineer)}</table>
    <h4>Machines</h4><table class="job-list"><thead><tr><th>Done</th><th>Modality</th><th>Make / model</th><th>Serial no.</th><th>Tube</th><th>kVp / mA</th><th>Location</th><th>Service</th></tr></thead><tbody>
      ${r.items.map((i) => `<tr><td class="box">☐</td><td>${esc(MODALITIES[i.modality])}</td><td>${esc(makeModel(i))}</td><td>${esc(i.serialNo)}</td><td>${esc(i.tubeSerial || '–')}</td><td>${esc(i.maxKvp ?? '–')} / ${esc(i.maxMa ?? '–')}</td><td>${esc(i.room || '–')}</td><td>${esc(SERVICE_TYPES[i.serviceType])}</td></tr>`).join('')}</tbody></table>
    <h4>On-site checklist</h4><ul class="job-check">${CHECKLIST.map((c) => `<li>☐ ${esc(c)}</li>`).join('')}</ul>
    <h4>Notes</h4><div class="job-notes">${esc(r.notes || '')}</div>
    <footer><div>Engineer's signature and date</div><div>Client's signature, name and seal</div></footer></div>`;
}
