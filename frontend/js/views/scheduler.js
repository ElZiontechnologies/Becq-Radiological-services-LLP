/*
 * Scheduler: month, week and day calendar, booking, moving a visit, renewal reminder and history.
 * BECQ's order of work: the office confirms the date with the hospital and books it here; Admin or Technical Manager
 * then assign the engineer from Staff Management.
 */
import {
  $, $$, SERVICE_TYPES, badge, busy, dueBadge, empty, esc, facts, field, fmtDate, fmtTime, formValues, get, input, modality,
  modal, onClick, options, pageHead, plural, post, put, query, reasonField, requireReason, select, statusBadge, table, textarea,
  toast, today, debounce
} from '../core.js';
import { makeModel, needsQa } from '../domain.js';
import { clientPicker, go, load } from './shared.js';

export function schedulerPage(box, { params, query: q }) {
  const [page, id] = params;
  if (page === 'new') return load(box, () => bookPage(box, q));
  if (page === 'visit' && id) return load(box, () => visitPage(box, id));
  if (page === 'renewals') return load(box, () => renewalsPage(box, q));
  if (page === 'history') return load(box, () => historyPage(box));
  return load(box, () => calendarPage(box, q));
}

function tabs(current, canBook) {
  const all = [['', 'Calendar', true], ['renewals', 'Renewal reminder', canBook], ['history', 'History', true]];
  const links = all.filter((t) => t[2]).map(([key, label]) => `<a class="${key === current ? 'on' : ''}" href="#scheduler${key ? '/' + key : ''}">${label}</a>`);
  // The workload board is Staff Management's own screen, never a copy of it.
  if (canBook) links.push('<a href="#staff-management?tasks=VISIT">Engineer workload ↗</a>');
  return `<div class="tabs sch-tabs">${links.join('')}</div>`;
}

const bookButton = (canBook) => canBook ? '<a class="btn pri" href="#scheduler/new" data-new>+ Schedule visit</a>' : '';

/* ---------- Calendar ---------- */

const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VIEWS = { month: 'Month', week: 'Week', day: 'Day' };

const parts = (d) => d.split('-').map(Number);
const addDays = (d, n) => { const [y, m, dd] = parts(d); return iso(y, m - 1, dd + n); };
const weekday = (d) => { const [y, m, dd] = parts(d); return (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7; };
const longDate = (d, opts) => { const [y, m, dd] = parts(d); return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(Date.UTC(y, m - 1, dd)); };
/** A real calendar date: "2026-02-30" is refused rather than rolled into March. */
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && addDays(s, 0) === s;

/** What the address asks for: view, the day it centres on, and the engineer filter (SC-02). */
function wanted(q) {
  const view = Object.hasOwn(VIEWS, q.get('view') || '') ? q.get('view') : 'month';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.get('month') || '') ? q.get('month') : '';
  const date = isDate(q.get('date')) ? q.get('date') : month ? month + '-01' : today();
  const engineer = /^\d+$/.test(q.get('engineer') || '') ? q.get('engineer') : '';
  return { view, date, engineer };
}

/** The days on screen and the arrows either side. */
function period(view, date) {
  if (view === 'day') {
    return { days: [date], prev: addDays(date, -1), next: addDays(date, 1), title: longDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), unit: 'day' };
  }
  if (view === 'week') {
    const start = addDays(date, -weekday(date));
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    return { days, prev: addDays(start, -7), next: addDays(start, 7), title: `${fmtDate(days[0])} – ${fmtDate(days[6])}`, unit: 'week' };
  }
  const [y, m] = parts(date);
  const first = iso(y, m - 1, 1);
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = weekday(first);
  const cells = Math.ceil((lead + length) / 7) * 7;
  return {
    days: Array.from({ length: cells }, (_, i) => iso(y, m - 1, 1 - lead + i)), month: first.slice(0, 7),
    prev: iso(y, m - 2, 1), next: iso(y, m, 1), title: longDate(first, { month: 'long', year: 'numeric' }), unit: 'month'
  };
}

async function calendarPage(box, q) {
  const now = today();
  const { view, date, engineer } = wanted(q);
  const p = period(view, date);
  const data = await get('/api/scheduler/visits' + query({ from: p.days[0], to: p.days.at(-1), engineerId: engineer }));
  const { items, canBook } = data;
  // Engineers get only their own visits, so they get no filter.
  const engineers = data.engineers || [];
  const everyone = 'engineers' in data;
  const byDay = Map.groupBy ? Map.groupBy(items, (v) => v.visitDate) : group(items);
  const link = (o) => '#scheduler' + query({ view: view === 'month' ? '' : view, date, engineer, ...o });
  const shown = p.month ? items.filter((v) => v.visitDate.startsWith(p.month)).length : items.length;
  const who = engineers.find((e) => String(e.id) === engineer);
  const choices = { ' 0': 'To be assigned', ...Object.fromEntries(engineers.map((e) => [' ' + e.id, e.name + (e.active ? '' : ' (disabled)')])) };
  const filter = everyone ? `<select data-engineer aria-label="Engineer">${options(choices, engineer ? ' ' + engineer : '', 'All engineers')}</select>` : '';
  const sub = !everyone ? 'Your visits' : engineer === '0' ? 'Visits waiting for an engineer' : who ? `Visits of ${esc(who.name)}` : '';

  const body = view === 'day' ? dayList(p.days[0], items, canBook)
    : view === 'week' ? `<div class="sch-cal sch-wk"><div class="sch-days">${p.days.map((d) => weekColumn(d, byDay.get(d) || [], now, link)).join('')}</div></div>`
      : `<div class="sch-cal"><div class="sch-week">${WEEK.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="sch-days">${p.days.map((d) => {
        const visits = byDay.get(d) || [];
        const cls = [d.startsWith(p.month) ? '' : 'out', d === now ? 'now' : '', visits.length ? 'has' : ''].filter(Boolean).join(' ');
        return `<div class="sch-day ${cls}"><time datetime="${d}"><a href="${link({ view: 'day', date: d })}" aria-label="${fmtDate(d)}, day view"><b>${Number(d.slice(8))}</b><span>${fmtDate(d)}</span></a></time>${visits.map((v) => chip(v)).join('')}</div>`;
      }).join('')}</div></div>`;

  box.innerHTML = pageHead('Scheduler', bookButton(canBook), sub) + tabs('', canBook) +
    `<div class="sch-bar"><a class="btn sm" href="${link({ date: p.prev })}" aria-label="Previous ${p.unit}">‹</a><h3>${esc(p.title)}</h3><a class="btn sm" href="${link({ date: p.next })}" aria-label="Next ${p.unit}">›</a>
      <a class="btn sm" href="${link({ date: '' })}">Today</a><span class="sub">${plural(shown, 'visit')}</span>
      <span class="sch-tools">${filter}<span class="toggle">${Object.entries(VIEWS).map(([k, label]) => `<a class="${k === view ? 'on' : ''}" href="${link({ view: k === 'month' ? '' : k })}">${label}</a>`).join('')}</span></span></div>
    ${body}${items.length || view === 'day' ? '' : empty(`No visits in this ${p.unit}`)}`;

  const pick = $('[data-engineer]', box);
  if (pick) pick.addEventListener('change', () => go(link({ engineer: pick.value.trim() }).slice(1)));
}

/** One day of the week view: every visit with its city and machine count. */
function weekColumn(d, visits, now, link) {
  return `<div class="sch-day ${d === now ? 'now' : ''} ${visits.length ? 'has' : ''}"><time datetime="${d}"><a href="${link({ view: 'day', date: d })}"><span class="sch-wd">${WEEK[weekday(d)]}</span> <b>${Number(d.slice(8))}</b><span>${fmtDate(d)}</span></a></time>
    ${visits.map((v) => chip(v, true)).join('') || '<p class="sub sch-none">No visits</p>'}</div>`;
}

/** The day view: what each engineer is doing that day, with the next step for each visit. */
function dayList(d, items, canBook) {
  if (!items.length) return empty(`No visits on ${fmtDate(d)}`, canBook && d >= today() ? '<a class="btn" href="#scheduler/new">+ Schedule visit</a>' : '');
  return table(['Client Name', 'Request ID', 'Machines', 'Engineer', 'Status', ''], items.map((v) => `<tr>
    <td><a href="#scheduler/visit/${v.id}"><b>${esc(v.clientName)}</b></a><small>${esc(v.clientCity)}</small></td>
    <td><a href="#scheduler/visit/${v.id}">${esc(v.requestNo)}</a>${v.priority === 'URGENT' ? ' ' + badge('Urgent', 'red') : ''}</td>
    <td>${esc(v.machines)}</td><td>${esc(v.engineer || 'To be assigned')}</td><td>${visitBadge(v)}</td>
    <td class="right"><a class="btn sm" href="#scheduler/visit/${v.id}">Visit</a></td></tr>`));
}

function group(items) {
  const map = new Map();
  items.forEach((v) => map.set(v.visitDate, [...(map.get(v.visitDate) || []), v]));
  return map;
}

/** A visit on the calendar; it opens the visit inside the Scheduler. */
const chip = (v, more) => `<div class="sch-chip ${v.status === 'IN_PROGRESS' ? 'started' : v.engineer ? '' : 'pending'}"><a href="#scheduler/visit/${v.id}" title="${esc(`${v.requestNo} · ${v.clientCity}`)}"><b>${esc(v.clientName)}</b><small>${esc(v.engineer || 'Engineer to assign')}</small>${more ? `<small>${esc(v.clientCity)} · ${plural(v.machines, 'machine')}</small>` : ''}</a></div>`;

/** A booked visit's request is still NEW in Service until an engineer is assigned. */
const visitBadge = (v) => v.cancelledAt ? badge('Visit cancelled', 'grey')
  : v.status === 'NEW' ? badge('Engineer to assign', 'amber') : statusBadge(v.status);

/** Asks why, cancels the visit, then runs done. The request itself stays open for a new visit. */
const cancelVisit = (v, done) => modal({
  title: `Cancel the visit of ${v.requestNo}`, submit: 'Cancel visit', danger: true,
  body: `<p class="sub">${esc(v.clientName)}, ${fmtDate(v.visitDate)}. The request stays open, so it can be booked again.</p>` +
    reasonField(500, 'Reason (at least 10 characters)'),
  onSubmit: async ({ reason }) => {
    requireReason(reason, 10);
    await post(`/api/scheduler/visits/${v.id}/cancel`, { version: v.version, reason });
    toast(`Visit of ${v.requestNo} cancelled`);
    done();
  }
});

/* ---------- Booking ---------- */

const numberOf = (value) => value ? Number(value) : null;

const ackField = '<div class="f wide" data-field="acknowledge" hidden><div class="err" role="alert"></div><label class="check"><input type="checkbox" id="sch-ack"> I have seen this warning. Keep this engineer on the new date</label></div>';

/** Saves, and shows the certificate warning with its tick box when the server asks for it. */
async function save(form, work) {
  const ack = $('[data-field="acknowledge"]', form);
  const ok = await busy($('.btn.pri', form), () => work($('#sch-ack', form).checked), form);
  if (!ok && $('.err', ack).textContent) ack.hidden = false;
}

/** A warning belongs to one date; changing it asks again. */
function resetAck(form) {
  $$('[name=visitDate]', form).forEach((el) => el.addEventListener('change', () => {
    $('#sch-ack', form).checked = false;
    $('[data-field="acknowledge"]', form).hidden = true;
    $('[data-field="acknowledge"] .err', form).textContent = '';
  }));
}

const done = (verb, r) => toast(`${r.requestNo} ${verb}${r.taskCreated ? '. The engineer\'s task moved too' : ''}`);

/**
 * The whole booking happens here. "New visit": pick the client and machines (read from the Client Dashboard and
 * Equipment Register APIs) and the date; the server makes the service request with the Service module's own rules.
 * "Waiting request": a request someone already raised in Service. Either way the user stays in the Scheduler.
 */
async function bookPage(box, q) {
  const id = (name) => /^\d+$/.test(q.get(name) || '') ? q.get(name) : '';
  const wanted = id('request');
  const o = await get('/api/scheduler/options' + query({ requestId: wanted }));
  const waiting = Object.fromEntries(o.requests.map((r) => [' ' + r.id, `${r.requestNo} · ${r.clientName}, ${r.clientCity} · ${plural(r.machines, 'machine')}${r.priority === 'URGENT' ? ' · URGENT' : ''}`]));
  let mode = wanted ? 'request' : 'new';
  let client = null;
  if (mode === 'new' && id('client')) {
    client = await get(`/api/clients/${id('client')}`);
    if (!client.active) client = null;
  }
  const machineWanted = Number(id('equipment')) || null;

  box.innerHTML = pageHead('Schedule visit', '', 'Book the date the hospital confirmed. The engineer is assigned in Staff Management') + tabs('new', true) +
    (wanted && !waiting[' ' + wanted] ? '<div class="note amber">This request is not waiting for a visit. Choose another or book a new visit.</div>' : '') +
    `<div class="toggle sch-mode">
      <a href="#" data-mode="new">New visit</a>
      <a href="#" data-mode="request">Waiting requests (${o.requests.length})</a></div>
    <form class="form crm-form" novalidate>
      <div class="wide" data-part="new">
        ${field('clientId', 'Client Name', '<div data-client></div>', { wide: true, required: true })}
        <div class="f wide" data-field="items"><label>Machines <i>*</i></label><div data-machines></div><div class="err" role="alert"></div></div>
        ${field('serviceType', 'Service', select('serviceType', options(SERVICE_TYPES, 'QA_TEST')))}
        ${field('priority', 'Priority', select('priority', options({ NORMAL: 'Normal', URGENT: 'Urgent' }, 'NORMAL')))}
        ${field('notes', 'Notes for the visit', textarea('notes', '', 'rows="2" maxlength="2000" placeholder="Contact person, timing the hospital asked for…"'), { wide: true })}
      </div>
      <div class="wide" data-part="request">
        ${o.requests.length ? field('requestId', 'Request ID', select('requestId', options(waiting, wanted && waiting[' ' + wanted] ? ' ' + wanted : '', 'Choose a waiting request')), { required: true, wide: true })
          : empty('No request is waiting for a visit. Book a new visit instead')}
      </div>
      ${field('visitDate', 'Visit date', input('visitDate', '', `type="date" min="${today()}"`), { required: true, hint: 'The date the hospital confirmed' })}
      <div class="form-actions"><a class="btn" href="#scheduler">Cancel</a><button class="btn pri">Book visit</button></div></form>`;

  const form = $('form', box);
  const list = $('[data-machines]', form);
  const type = form.elements.serviceType;
  let machines = [];
  let asked = 0;

  const show = () => {
    $$('[data-mode]', box).forEach((a) => a.classList.toggle('on', a.dataset.mode === mode));
    $$('[data-part]', form).forEach((part) => {
      part.hidden = part.dataset.part !== mode;
      // Hidden fields are not sent: formValues skips disabled ones.
      $$('input, select, textarea', part).forEach((el) => { el.disabled = part.hidden; });
    });
  };
  $$('[data-mode]', box).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); mode = a.dataset.mode; show(); }));

  const openIn = (m) => ((m.openServices || '').split(',').find((s) => s.startsWith(type.value + '=')) || '').split('=')[1];
  const draw = () => {
    if (!client) { list.innerHTML = '<div class="sch-machines-empty">Choose a client above. Its machines appear here with a tick box each.</div>'; return; }
    if (!machines.length) { list.innerHTML = `<div class="sch-machines-empty">${esc(client.name)} has no machines in service yet. <a href="#equipment-register/new?client=${client.id}">Add a machine in the Equipment Register</a></div>`; return; }
    const kept = new Set($$('[data-machine]:checked', list).map((b) => Number(b.dataset.machine)));
    const on = (m) => !openIn(m) && (kept.has(m.id) || (machineWanted ? m.id === machineWanted : !kept.size && type.value === 'QA_TEST' && needsQa(m) && m.status === 'IN_SERVICE'));
    list.innerHTML = machines.map((m) => `<label class="machine${openIn(m) ? ' off' : ''}"><input type="checkbox" data-machine="${m.id}" ${on(m) ? 'checked' : ''} ${openIn(m) ? 'disabled' : ''}>
      ${modality(m.modality)}<b>${esc(m.serialNo)}</b><span>${esc(makeModel(m))}</span>${dueBadge(m)}${m.status === 'UNDER_REPAIR' ? badge('Under repair', 'amber') : ''}${openIn(m) ? `<small>Already in ${esc(openIn(m))}: book that request under Waiting requests</small>` : ''}</label>`).join('');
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
  clientPicker($('[data-client]', form), { preset: client, onPick: pick });
  // A new system has no clients yet; say where they come from instead of an empty search.
  if (!(await get('/api/clients' + query({ active: true, page: 1 }))).total) {
    $('[data-field="clientId"] .hint', form).innerHTML = 'No clients yet. <a href="#client-dashboard/new">Add the first client in the Client Dashboard</a>';
  }
  type.addEventListener('change', draw);
  show();
  await pick(client);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(form);
    const body = mode === 'request'
      ? { requestId: numberOf(v.requestId), visitDate: v.visitDate }
      : { clientId: client ? client.id : null, equipmentIds: $$('[data-machine]:checked', list).map((b) => Number(b.dataset.machine)), serviceType: v.serviceType, priority: v.priority, notes: v.notes, visitDate: v.visitDate };
    busy($('.btn.pri', form), async () => {
      const r = await post('/api/scheduler/visits', body);
      toast(`${r.requestNo} booked for ${fmtDate(v.visitDate)}. Assign the engineer in Staff Management`);
      go('scheduler' + query({ view: 'day', date: v.visitDate }));
    }, form);
  });
}

/* ---------- One visit ---------- */

const ACTIONS = { SCHEDULED: 'Booked', RESCHEDULED: 'Rescheduled', CANCELLED: 'Visit cancelled' };
const action = (h) => h.action === 'REASSIGNED' ? (h.oldEngineer ? 'Engineer changed' : 'Engineer assigned') : ACTIONS[h.action] || h.action;
const changed = (from, to) => from && from !== to ? `<s>${esc(from)}</s> → <b>${esc(to)}</b>` : esc(to || 'To be assigned');

async function visitPage(box, id) {
  const v = await get(`/api/scheduler/visits/${encodeURIComponent(id)}`);
  box.innerHTML = pageHead(`${esc(v.clientName)} ${visitBadge(v)}`, v.canCancel ? '<button class="btn" data-cancel>Cancel visit</button>' : '', `${esc(v.requestNo)} · visit on ${fmtDate(v.visitDate)}`) +
    (v.cancelledAt ? `<div class="note">Visit cancelled: ${esc(v.cancelReason)}</div>` : '') +
    `<div class="split even"><div><h3>Visit</h3>${facts([['Client Name', v.clientName], ['Request ID', v.requestNo], ['Date', fmtDate(v.visitDate)], ['Engineer', v.engineer || 'To be assigned'], ['City', v.clientCity], ['Machines', v.machines], ['Staff task', v.staffTaskRef]])}${engineerNote(v)}</div>
    <div><h3>Reschedule</h3>${v.canChange ? `<form class="form" novalidate>
      ${field('visitDate', 'Visit date', input('visitDate', v.visitDate, `type="date" min="${today()}"`), { required: true, hint: 'The date the hospital asked for' })}
      ${field('reason', 'Reason', textarea('reason', '', 'rows="2" maxlength="500"'), { wide: true })}
      ${ackField}<div class="form-actions"><button class="btn pri">Save change</button></div></form>` : '<p class="sub">This visit can\'t be changed by you, or its request has started or closed.</p>'}</div></div>
    <h3>History</h3>${table(['When', 'Change', 'Date', 'Engineer', 'Reason', 'By'], v.history.map((h) => `<tr><td>${fmtTime(h.at)}</td><td>${esc(action(h))}</td>
      <td>${changed(h.oldDate && fmtDate(h.oldDate), fmtDate(h.newDate))}</td><td>${changed(h.oldEngineer, h.newEngineer)}</td>
      <td>${esc(h.reason || '–')}${h.warnings ? `<small>Accepted: ${esc(h.warnings)}</small>` : ''}</td><td>${esc(h.by)}</td></tr>`))}`;
  onClick(box, '[data-cancel]', () => cancelVisit(v, () => load(box, () => visitPage(box, id))));
  const form = $('form', box);
  if (!form) return;
  resetAck(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = formValues(form);
    save(form, async (acknowledge) => {
      const r = await put(`/api/scheduler/visits/${v.id}`, { visitDate: f.visitDate, version: v.version, reason: f.reason, acknowledge });
      done('changed', r);
      load(box, () => visitPage(box, id));
    });
  });
}

/** Assigning lives in Staff Management, never here; this only says where. */
function engineerNote(v) {
  if (!['NEW', 'SCHEDULED'].includes(v.status)) return '';
  if (!v.engineer) {
    return `<div class="note amber">No engineer yet. ${v.canAssign ? `<a href="#staff-management?visit=${v.id}">Assign one in Staff Management</a>` : 'Admin or the Technical Manager assign one in Staff Management.'}</div>`;
  }
  return v.canAssign ? `<p class="sub"><a href="#staff-management?visit=${v.id}">Change the engineer in Staff Management</a></p>` : '';
}

/* ---------- Renewal reminder ---------- */

const dueText = (days) => days < 0 ? badge(`Overdue ${plural(-days, 'day')}`, 'red') : badge(days === 0 ? 'Due today' : `Due in ${plural(days, 'day')}`, 'amber');

async function renewalsPage(box, q) {
  const days = [30, 60, 90].includes(Number(q.get('days'))) ? Number(q.get('days')) : 30;
  const r = await get('/api/scheduler/renewals' + query({ days }));
  const shown = r.cities.reduce((n, c) => n + c.machines.length, 0);
  const next = (m) => {
    if (m.visitId) return `<a class="btn sm" href="#scheduler/visit/${m.visitId}">Booked ${fmtDate(m.visitDate)}</a><small>${esc(m.openRequest)}</small>`;
    if (m.openStatus === 'NEW') return `<a class="btn sm" href="#scheduler/new?request=${m.openRequestId}">Book visit</a><small>${esc(m.openRequest)}</small>`;
    if (m.openRequestId) return `${statusBadge(m.openStatus)}<small>${esc(m.openRequest)}</small>`;
    return r.canBook ? `<a class="btn pri sm" href="#scheduler/new?client=${m.clientId}&equipment=${m.id}">Book visit</a>` : '–';
  };
  box.innerHTML = pageHead('Renewal reminder', `<div class="toggle">${[30, 60, 90].map((d) => `<a class="${d === days ? 'on' : ''}" href="#scheduler/renewals?days=${d}">${d} days</a>`).join('')}</div>`, 'Overdue machines are included') +
    tabs('renewals', true) +
    (shown < r.total ? `<div class="note amber">Showing the first ${shown} of ${r.total} machines</div>` : '') +
    (r.cities.map((c) => `<h3>${esc(c.city)} <span class="sub">${plural(c.machines.length, 'machine')}</span></h3>${table(['Client Name', 'Modality', 'Serial no.', 'Last QA', 'Next due', 'Status', 'Request ID'], c.machines.map((m) => `<tr>
      <td><a href="#client-dashboard/${m.clientId}">${esc(m.clientName)}</a></td><td>${modality(m.modality)}<small>${esc([m.make, m.model].filter(Boolean).join(' '))}</small></td>
      <td><a href="#equipment-register/${m.id}"><b>${esc(m.serialNo)}</b></a></td><td>${fmtDate(m.lastQaDate)}</td><td>${fmtDate(m.nextDueDate)}</td>
      <td>${dueText(m.daysLeft)}${m.status === 'UNDER_REPAIR' ? ' ' + badge('Under repair', 'amber') : ''}</td><td>${next(m)}</td></tr>`))}`).join('') || empty(`No machine is due in the next ${days} days`));
}

/* ---------- History ---------- */

/** Reminder to the hospital about its visit. The buttons are placeholders until sending is built. */
const WA_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.4.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3a2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1 2.7 11.5 11.5 0 0 0 4.4 3.9c1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';
const MAIL_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>';
const reminderButtons = (v) => `<span class="sch-remind">
  <button type="button" class="btn sm icon-only wa" data-remind="WhatsApp" title="WhatsApp reminder" aria-label="WhatsApp reminder for ${esc(v.requestNo)}">${WA_ICON}</button>
  <button type="button" class="btn sm icon-only mail" data-remind="Mail" title="Mail reminder" aria-label="Mail reminder for ${esc(v.requestNo)}">${MAIL_ICON}</button></span>`;

async function historyPage(box) {
  const first = await get('/api/scheduler/history');
  box.innerHTML = pageHead('Scheduling history', bookButton(first.canBook), 'Every visit, with completed and cancelled requests') + tabs('history', first.canBook) +
    '<div class="filters"><input type="search" data-search placeholder="Search request no., client or engineer  ( / )" aria-label="Search visits"></div><div class="sch-history" data-list></div>';
  const list = $('[data-list]', box);
  let asked = 0;
  const draw = ({ items }) => {
    list.innerHTML = items.length ? table(['Visit date', 'Client Name', 'Request ID', 'Engineer', 'Status', 'Reminder', ''], items.map((v) => `<tr><td>${fmtDate(v.visitDate)}</td><td><a href="#scheduler/visit/${v.id}"><b>${esc(v.clientName)}</b></a><small>${esc(v.clientCity)}</small></td>
      <td>${esc(v.requestNo)}</td><td>${esc(v.engineer || 'To be assigned')}</td><td>${visitBadge(v)}${v.cancelledAt ? `<small>${esc(v.cancelReason)}</small>` : ''}</td>
      <td>${v.canCancel ? reminderButtons(v) : ''}</td>
      <td class="right">${v.canCancel ? `<button class="btn sm" data-cancel="${v.id}">Cancel</button>` : ''}</td></tr>`)) : empty('No visits found');
    // Every redraw makes new buttons, so they are wired here.
    onClick(list, '[data-remind]', (button) => toast(`${button.dataset.remind} reminder is coming soon`));
    onClick(list, '[data-cancel]', (button) => cancelVisit(items.find((v) => v.id === Number(button.dataset.cancel)), refresh));
  };
  draw(first);
  const box2 = $('[data-search]', box);
  const refresh = () => {
    const mine = ++asked;
    load(list, async () => {
      const found = await get('/api/scheduler/history' + query({ q: box2.value.trim() }));
      if (mine === asked) draw(found);
    }, 3);
  };
  box2.addEventListener('input', debounce(refresh));
}
