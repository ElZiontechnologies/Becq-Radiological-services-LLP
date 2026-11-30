/* Service: request list and board, new request, and the request page with its job card. */
import {
  $, $$, MODALITIES, REQUEST_STATUS, SERVICE_TYPES, ITEM_STATUS, badge, busy, can, dayOf, daysBetween, debounce, dueBadge, empty, esc, facts, field,
  fmtDate, fmtTime, formValues, get, icon, input, itemBadge, modal, modality, options, pageHead, plural, post, printHtml, query, refuse, searchBox, select,
  statusBadge, stuckBadge, table, textarea, toast, today
} from '../core.js';
import { studio } from './studio.js';
import { clientPicker, go, keepFilters, load, startQa } from './shared.js';

export function servicePage(box, { params, query: q }) {
  const [id] = params;
  if (id === 'new') return load(box, () => newPage(box, q));
  if (id) return load(box, () => requestPage(box, id));
  return listPage(box, q);
}

const OPEN = ['NEW', 'SCHEDULED', 'IN_PROGRESS'];

/** "open for 5 d": amber after 3 days, red when stuck. Closed requests show nothing. */
const age = (r) => OPEN.includes(r.status) ? badge(`open for ${r.daysOpen} d`, r.stuck ? 'red' : r.daysOpen > 3 ? 'amber' : 'grey') : '';

/* ---------- List and board ---------- */

function listPage(box, q) {
  const board = q.get('view') === 'board';
  const state = { q: q.get('q') || '', status: board ? '' : q.get('status') || '', from: board ? '' : q.get('from') || '', to: board ? '' : q.get('to') || '' };
  box.innerHTML = pageHead('Service', `<div class="toggle"><a class="${board ? '' : 'on'}" href="#service">List</a><a class="${board ? 'on' : ''}" href="#service?view=board">Board</a></div>
    ${can.editRequests() ? '<a class="btn pri" href="#service/new" data-new>+ New request</a>' : ''}`) +
    `<div class="filters">${searchBox('Search request no. or client  ( / )', state.q)}
      ${board ? '' : `<select data-f="status" aria-label="Status">${options(REQUEST_STATUS, state.status, 'Any status')}</select>
      <label class="inline">From <input type="date" data-f="from" value="${esc(state.from)}"></label><label class="inline">To <input type="date" data-f="to" value="${esc(state.to)}"></label>`}</div><div data-list></div>`;
  const list = $('[data-list]', box);
  let asked = 0;
  const refresh = () => {
    const mine = ++asked;
    // A late keystroke must not change the address of the page opened after this one.
    if (!box.isConnected) return undefined;
    keepFilters('service', { view: board ? 'board' : '', ...state });
    return load(list, async () => {
      const r = await get('/api/requests' + query(state));
      if (mine === asked) (board ? drawBoard : drawList)(list, r);
    });
  };
  $('[data-search]', box).addEventListener('input', debounce((e) => { state.q = e.target.value; refresh(); }));
  $$('[data-f]', box).forEach((f) => f.addEventListener('change', () => { state[f.dataset.f] = f.value; refresh(); }));
  refresh();
}

function drawList(list, r) {
  if (!r.items.length) { list.innerHTML = empty('No requests here'); return; }
  list.innerHTML = table(['Request', 'Date', 'Client', 'Machines', 'Visit', 'Priority', 'Age', 'Status'], r.items.map((x) => `<tr>
    <td class="nw"><a href="#service/${x.id}"><b>${esc(x.requestNo)}</b></a></td><td class="nw">${fmtDate(x.requestDate)}</td>
    <td><a href="#client-dashboard/${x.clientId}" data-client-id="${x.clientId}">${esc(x.clientName)}</a><small>${esc(x.clientCity)}</small></td>
    <td class="num">${x.machinesDone}/${x.machines}</td><td class="nw">${fmtDate(x.visitDate)}${x.engineer ? `<small>${esc(x.engineer)}</small>` : ''}</td>
    <td>${x.priority === 'URGENT' ? badge('Urgent', 'red') : 'Normal'}</td><td>${age(x) || '–'}</td>
    <td>${statusBadge(x.status)}${x.stuck ? ' ' + stuckBadge() : ''}</td></tr>`)) +
    `<div class="pager"><span>${r.total > r.items.length ? `Showing the first ${r.items.length} of ${r.total}. Use the filters to narrow the list.` : plural(r.total, 'request')}</span></div>`;
}

/** Cards move only when their status changes, so there is no drag and drop. */
function drawBoard(list, r) {
  const recent = (x) => x.status !== 'COMPLETED' || daysBetween(dayOf(x.completedAt), today()) <= 30;
  const columns = [['NEW', 'New'], ['SCHEDULED', 'Scheduled'], ['IN_PROGRESS', 'In progress'], ['COMPLETED', 'Completed · last 30 days']];
  list.innerHTML = `<div class="board">${columns.map(([status, title]) => {
    const cards = r.items.filter((x) => x.status === status && recent(x));
    return `<section><h3>${title} <span class="count">${cards.length}</span></h3>${cards.map((x) => `<a class="card${x.priority === 'URGENT' ? ' urgent' : ''}" href="#service/${x.id}" data-client-id="${x.clientId}">
      <b>${esc(x.clientName)}</b><small>${esc(x.requestNo)} · ${plural(x.machines, 'machine')}</small>
      <progress max="${x.machines}" value="${x.machinesDone}" aria-label="${x.machinesDone} of ${x.machines} done"></progress>
      <span class="meta">${x.visitDate ? `Visit ${fmtDate(x.visitDate)}` : ''} ${age(x)}${x.stuck ? ' ' + stuckBadge() : ''}</span></a>`).join('') || '<div class="none">None</div>'}</section>`;
  }).join('')}</div>`;
  $$('.card', list).forEach((card, i) => card.style.setProperty('--i', Math.min(i, 12)));
}

/* ---------- New request ---------- */

const DUE = ['OVERDUE', 'DUE_SOON', 'NO_QA'];

async function newPage(box, q) {
  if (!can.editRequests()) { box.innerHTML = empty('Your role is not allowed to create requests'); return; }
  let client = null;
  if (q.get('client')) {
    client = await get(`/api/clients/${encodeURIComponent(q.get('client'))}`);
    if (!client.active) { box.innerHTML = empty(`${client.name} is inactive`, `<a class="btn" href="#client-dashboard/${client.id}">Open client</a>`); return; }
  }
  const wanted = Number(q.get('equipment')) || null;
  box.innerHTML = pageHead('New request') + `<form class="form crm-form" novalidate>
    <fieldset><legend>Request</legend>
      ${field('clientId', 'Client', '<div data-client></div>', { wide: true, required: true })}
      ${field('requestDate', 'Request date', input('requestDate', today(), `type="date" max="${today()}"`), { required: true })}
      ${field('priority', 'Priority', select('priority', options({ NORMAL: 'Normal', URGENT: 'Urgent' }, 'NORMAL')))}
      ${field('serviceType', 'Service', select('serviceType', options(SERVICE_TYPES, 'QA_TEST')))}
      ${field('notes', 'Notes', textarea('notes', '', 'rows="3" maxlength="2000"'), { wide: true })}
    </fieldset>
    <fieldset data-field="items"><legend>Machines</legend><div class="wide" data-machines></div><div class="err wide" role="alert"></div></fieldset>
    <div class="form-actions"><button class="btn pri">Save request</button><a class="btn" href="#service">Cancel</a></div></form>`;
  const form = $('form', box);
  const list = $('[data-machines]', form);
  const type = form.elements.serviceType;
  let machines = [];
  let asked = 0;

  const draw = () => {
    if (!client) { list.innerHTML = empty('Choose a client to see its machines'); return; }
    if (!machines.length) { list.innerHTML = empty('This client has no machines in service', `<a class="btn" href="#equipment-register/new?client=${client.id}">Add a machine</a>`); return; }
    const openIn = (m) => ((m.openServices || '').split(',').find((s) => s.startsWith(type.value + '=')) || '').split('=')[1];
    const tick = (m) => !openIn(m) && (wanted ? m.id === wanted : type.value === 'QA_TEST' && DUE.includes(m.dueStatus));
    const ticked = machines.filter(tick).length;
    list.innerHTML = (ticked && !wanted ? `<div class="note blue">${icon('spark')}${plural(ticked, 'machine')} due soon ${ticked === 1 ? 'is' : 'are'} ticked for you</div>` : '') +
      machines.map((m) => `<label class="machine${openIn(m) ? ' off' : ''}"><input type="checkbox" data-machine="${m.id}" ${tick(m) ? 'checked' : ''} ${openIn(m) ? 'disabled' : ''}>
        ${modality(m.modality)}<b>${esc(m.serialNo)}</b><span>${esc([m.make, m.model].filter(Boolean).join(' '))}</span>${dueBadge(m)}${openIn(m) ? `<small>Already in ${esc(openIn(m))}</small>` : ''}</label>`).join('');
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
    eyebrow: 'Service',
    title: 'New request',
    back: client ? `#client-dashboard/${client.id}` : '#service',
    preview: () => {
      const chosen = $$('[data-machine]:checked', list).map((b) => machines.find((m) => m.id === Number(b.dataset.machine))).filter(Boolean);
      const el = form.elements;
      return `<div class="pv-head"><span class="pv-mark">${chosen.length}</span>${el.priority.value === 'URGENT' ? badge('Urgent', 'red') : ''}</div>
        <b class="pv-name">${esc(client ? client.name : 'Choose a client')}</b><span class="pv-sub">${plural(chosen.length, 'machine')} · ${esc(SERVICE_TYPES[el.serviceType.value])} · ${fmtDate(el.requestDate.value)}</span>
        <ul class="hv-due">${chosen.slice(0, 8).map((m) => `<li><span>${esc(MODALITIES[m.modality])} <em>${esc(m.serialNo)}</em></span>${dueBadge(m)}</li>`).join('')}</ul>
        ${chosen.length > 8 ? `<small class="pv-sub">and ${chosen.length - 8} more</small>` : ''}${chosen.length ? '' : '<small class="pv-sub">Tick the machines to visit</small>'}`;
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.form-actions .btn.pri', form), async () => {
      const { serviceType, ...values } = formValues(form);
      const items = $$('[data-machine]:checked', list).map((b) => ({ equipmentId: Number(b.dataset.machine), serviceType }));
      const saved = await post('/api/requests', { ...values, clientId: client ? client.id : null, items });
      toast(`Request ${saved.requestNo} created`);
      go(`service/${saved.id}`);
    }, form);
  });
}

/* ---------- Request page ---------- */

async function requestPage(box, id) {
  const path = `/api/requests/${encodeURIComponent(id)}`;
  const [r, notes, activity] = await Promise.all([get(path), get(path + '/notes'), get(path + '/activity')]);
  const open = OPEN.includes(r.status);
  const edit = can.editRequests();
  box.innerHTML = pageHead(`${esc(r.requestNo)} ${statusBadge(r.status)}${r.priority === 'URGENT' ? ' ' + badge('Urgent', 'red') : ''}${r.stuck ? ' ' + stuckBadge() : ''}`,
    `<button class="btn" data-job>${icon('print')}Job card</button>${edit && open ? '<button class="btn" data-cancel>Cancel request</button>' : ''}`,
    `<a href="#client-dashboard/${r.clientId}">${esc(r.clientName)}</a> · requested ${fmtDate(r.requestDate)}${r.createdBy ? ` by ${esc(r.createdBy)}` : ''} ${age(r)}`) +
    stepper(r) +
    (r.status === 'CANCELLED' ? `<div class="note">Cancelled: ${esc(r.cancelReason)}</div>` : '') +
    `<h3>Machines</h3>${table(['Modality', 'Serial no.', 'Room', 'Service', 'Status', 'ULR', ''], r.items.map((i) => {
      const pending = open && ['PENDING', 'IN_PROGRESS'].includes(i.itemStatus);
      return `<tr><td>${modality(i.modality)}</td><td><a href="#equipment-register/${i.equipmentId}"><b>${esc(i.serialNo)}</b></a><small>${esc([i.make, i.model].filter(Boolean).join(' '))}</small></td><td>${esc(i.room || '–')}</td><td>${esc(SERVICE_TYPES[i.serviceType])}</td>
        <td>${itemBadge(i.itemStatus)}${i.notTestedReason ? `<small>${esc(i.notTestedReason)}</small>` : ''}</td><td>${esc(i.ulrNo || '–')}${i.reportDate ? `<small>${fmtDate(i.reportDate)}</small>` : ''}</td>
        <td class="right">${pending ? startQa(i) : ''}${pending && edit ? ` <button class="btn sm quiet grey" data-not-tested="${i.id}">Not tested</button>` : ''}</td></tr>`;
    }))}
    <div class="split even"><div><h3>Visit</h3>${r.visitDate ? facts([['Visit date', fmtDate(r.visitDate)], ['Engineer', r.engineer]]) : empty('No visit booked yet')}<p class="sub">Booked in the Scheduler</p>
      ${r.notes ? `<h3>Request notes</h3><p class="pre">${esc(r.notes)}</p>` : ''}
      <h3>Notes</h3><div class="notes">${notes.items.map((n) => `<div><b>${esc(n.authorName)}</b> <time>${fmtTime(n.createdAt)}</time><p class="pre">${esc(n.body)}</p></div>`).join('') || '<p class="sub">No notes yet</p>'}</div>
      ${edit ? `<form class="form note-form" novalidate>${field('body', 'Add a note', textarea('body', '', 'rows="2" maxlength="2000"'))}<button class="btn">Add note</button></form>` : ''}</div>
    <div><h3>Activity</h3>${activity.items.length ? '' : empty('No activity recorded')}<ol class="timeline">${activity.items.map((a) => `<li><time>${fmtTime(a.at)}</time><span>${activityText(a)}${a.by ? ` · ${esc(a.by)}` : ''}</span></li>`).join('')}</ol></div></div>`;

  const reload = () => load(box, () => requestPage(box, id));
  $('[data-job]', box).addEventListener('click', () => printHtml(jobCard(r), 'print-job'));
  const cancel = $('[data-cancel]', box);
  if (cancel) cancel.addEventListener('click', () => modal({
    title: `Cancel ${r.requestNo}`, submit: 'Cancel request', danger: true,
    body: '<p class="sub">This can\'t be undone.</p>' + field('reason', 'Reason (at least 10 characters)', textarea('reason', '', 'rows="3" maxlength="500"'), { required: true }),
    onSubmit: async ({ reason }) => {
      if (!reason || reason.length < 10) refuse('reason', 'Write a reason of at least 10 characters');
      await post(path + '/cancel', { reason });
      toast(`${r.requestNo} cancelled`);
      reload();
    }
  }));
  $$('[data-not-tested]', box).forEach((button) => button.addEventListener('click', () => modal({
    title: 'Mark as not tested', submit: 'Mark not tested',
    body: field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="500"'), { required: true }),
    onSubmit: async ({ reason }) => {
      await post(`${path}/items/${button.dataset.notTested}/not-tested`, { reason });
      reload();
    }
  })));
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

function activityText(a) {
  switch (a.action) {
    case 'CREATE': return 'Request created';
    case 'STATUS': return `${esc(REQUEST_STATUS[a.from])} → <b>${esc(REQUEST_STATUS[a.to])}</b>`;
    case 'ITEM': return `Machine ${esc(a.serialNo)}: <b>${esc(ITEM_STATUS[a.to])}</b>`;
    case 'NOTE': return 'Note added';
    default: return esc(a.action);
  }
}

/* ---------- Job card (A4) ---------- */

const CHECKLIST = ['Reported to the contact person', 'Machine details match this card', 'Licence / registration copy seen', 'Survey meter and QA kit calibration valid',
  'Room, shielding and warning signs checked', 'Test readings recorded for every machine', 'QR stickers fixed', 'Client briefed before leaving'];

function jobCard(r) {
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v || '–')}</td></tr>`;
  return `<div class="job"><header><div><b>BECQ Radiological Service Provider LLP</b><span>Service job card</span></div><div class="job-no">${esc(r.requestNo)}${r.priority === 'URGENT' ? ' · URGENT' : ''}</div></header>
    <table class="job-info">${row('Client', `${r.clientName} (${r.clientCode})`)}${row('Address', [r.address, r.city, r.district !== r.city && r.district, r.state, r.pin].filter(Boolean).join(', '))}
      ${row('Contact', [r.contactName, r.contactDesignation, r.contactPhone].filter(Boolean).join(' · ') || r.clientPhone)}${row('eLORA ID', r.eloraInstituteId)}
      ${row('Request date', fmtDate(r.requestDate))}${row('Visit date', fmtDate(r.visitDate))}${row('Engineer', r.engineer)}</table>
    <h4>Machines</h4><table class="job-list"><thead><tr><th>Done</th><th>Modality</th><th>Make / model</th><th>Serial no.</th><th>Tube</th><th>kVp / mA</th><th>Room</th><th>Service</th></tr></thead><tbody>
      ${r.items.map((i) => `<tr><td class="box">☐</td><td>${esc(MODALITIES[i.modality])}</td><td>${esc([i.make, i.model].filter(Boolean).join(' '))}</td><td>${esc(i.serialNo)}</td><td>${esc(i.tubeSerial || '–')}</td><td>${esc(i.maxKvp ?? '–')} / ${esc(i.maxMa ?? '–')}</td><td>${esc(i.room || '–')}</td><td>${esc(SERVICE_TYPES[i.serviceType])}</td></tr>`).join('')}</tbody></table>
    <h4>On-site checklist</h4><ul class="job-check">${CHECKLIST.map((c) => `<li>☐ ${esc(c)}</li>`).join('')}</ul>
    <h4>Notes</h4><div class="job-notes">${esc(r.notes || '')}</div>
    <footer><div>Engineer's signature and date</div><div>Client's signature, name and seal</div></footer></div>`;
}
