/*
 * Scheduler: month, week and day calendar, booking, moving a visit, renewal reminder and history.
 * BECQ's order of work: the office confirms the date with the hospital and books it here; Admin or Technical Manager
 * then assign the engineer from Staff Management.
 */
import {
  $, $$, PAGE_SIZE, SERVICE_TYPES, badge, busy, dueBadge, empty, esc, facts, field, fmtDate, fmtTime, formValues, get, input, itemBadge, modality,
  modal, onClick, options, pageHead, pager, plural, post, put, query, reasonField, refuse, requireReason, searchBox, select, statusBadge, table, textarea,
  toast, today, debounce, warning
} from '../core.js';
import { makeModel, needsQa } from '../domain.js';
import { clientPicker, go, load } from './shared.js';
import { MAIL_ICON, WA_ICON } from './service.js';
import { openTemplates, sendButtons, showLastReminded, wireSendButtons } from '../reminders/index.js';

export function schedulerPage(box, { params, query: q }) {
  const [page, id] = params;
  // Booking opens inline on the calendar page, also when another page links to #scheduler/new.
  if (page === 'new') return load(box, () => calendarPage(box, q, true));
  if (page === 'visit' && id) return load(box, () => visitPage(box, id));
  if (page === 'renewals') return load(box, () => renewalsPage(box, q));
  if (page === 'engineers') return load(box, () => engineersPage(box, q));
  if (page === 'history') return load(box, () => historyPage(box));
  return load(box, () => calendarPage(box, q));
}

function tabs(current, canBook) {
  const all = [['', 'Calendar', true], ['renewals', 'Renewal Reminder', canBook], ['history', 'Scheduling History', true], ['engineers', 'Engineers', canBook]];
  const links = all.filter((t) => t[2]).map(([key, label]) => `<a class="${key === current ? 'on' : ''}" href="#scheduler${key ? '/' + key : ''}">${label}</a>`);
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

async function calendarPage(box, q, booking = false) {
  const now = today();
  const { view, date, engineer } = wanted(q);
  const p = period(view, date);
  // The active engineers come back only for Admin and the Technical Manager, who may assign from the Schedule cards.
  const [data, people] = await Promise.all([
    get('/api/scheduler/visits' + query({ from: p.days[0], to: p.days.at(-1), engineerId: engineer })),
    view === 'month' ? get('/api/scheduler/engineers').catch(() => null) : null
  ]);
  const { items, canBook } = data;
  // Engineers get only their own visits, so they get no filter.
  const engineers = data.engineers || [];
  const everyone = 'engineers' in data;
  const byDay = Map.groupBy ? Map.groupBy(items, (v) => v.visitDate) : group(items);
  const link = (o) => '#scheduler' + query({ view: view === 'month' ? '' : view, date, engineer, ...o });
  const shown = p.month ? items.filter((v) => v.visitDate.startsWith(p.month)).length : items.length;
  const choices = { ' 0': 'To be assigned', ...Object.fromEntries(engineers.map((e) => [' ' + e.id, e.name + (e.active ? '' : ' (disabled)')])) };
  const filter = everyone ? `<select data-engineer aria-label="Engineer">${options(choices, engineer ? ' ' + engineer : '', 'All engineers')}</select>` : '';

  const body = view === 'day' ? dayList(p.days[0], items, canBook)
    : view === 'week' ? `<div class="sch-cal sch-wk"><div class="sch-days">${p.days.map((d) => weekColumn(d, byDay.get(d) || [], now, link)).join('')}</div></div>`
      : monthBoard(p, byDay, now, link, Boolean(people));

  box.innerHTML = pageHead('Scheduler', bookButton(canBook)) + tabs('', canBook) +
    `<div class="sch-bar${view === 'month' ? ' sch-bar-month' : ''}"><a class="btn sm" href="${link({ date: p.prev })}" aria-label="Previous ${p.unit}">‹</a><h3>${esc(p.title)}</h3><a class="btn sm" href="${link({ date: p.next })}" aria-label="Next ${p.unit}">›</a>
      <a class="btn sm" href="${link({ date: '' })}">Today</a><span class="sub">${plural(shown, 'visit')}</span>
      <span class="sch-tools">${filter}<span class="toggle">${Object.entries(VIEWS).map(([k, label]) => `<a class="${k === view ? 'on' : ''}" href="${link({ view: k === 'month' ? '' : k })}">${label}</a>`).join('')}</span></span></div>
    ${body}${items.length || view !== 'week' ? '' : empty(`No visits in this ${p.unit}`)}`;

  const pick = $('[data-engineer]', box);
  if (pick) pick.addEventListener('change', () => go(link({ engineer: pick.value.trim() }).slice(1)));
  if (view === 'month') wireBoard(box);
  if (people) onClick(box, '[data-assign-visit]', (button) => assignEngineer(items.find((v) => v.id === Number(button.dataset.assignVisit)), people, items));
  if (canBook) wireBooking(box, q, booking);
}

/**
 * "+ Schedule visit" opens the booking form in a popup card over the calendar, the same card as the other modules'
 * popups (.co-dialog). It sits inside the page, so drawing the page again after a booking also takes it away.
 */
function wireBooking(box, q, booking) {
  let opening = false;
  const open = async (asked) => {
    if (opening) return;
    opening = true;
    $('dialog.sch-dialog', box)?.remove();
    box.insertAdjacentHTML('beforeend', '<dialog class="co-dialog sch-dialog" aria-label="Schedule visit"><div class="sch-dialog-body"></div></dialog>');
    const dialog = $('dialog.sch-dialog', box);
    const body = $('.sch-dialog-body', dialog);
    dialog.addEventListener('close', () => {
      dialog.remove();
      // Opened from #scheduler/new (another page's link): closing returns to the plain calendar.
      if (location.hash.startsWith('#scheduler/new')) go('scheduler');
    });
    // The form is built while the card is still closed, then the card opens once, whole: no loading rows that grow
    // into the form and no staggered rise of its parts inside the card's own pop.
    try {
      await load(body, () => bookPage(body, asked, () => dialog.close()), 4);
    } finally {
      opening = false;
    }
    if (!dialog.isConnected) return;
    body.classList.remove('enter');
    dialog.showModal();
  };
  $$('a[href="#scheduler/new"]', box).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); open(new URLSearchParams()); }));
  if (booking) open(q);
}

/* ---------- Month: day tiles and the Schedule panel ---------- */

const BOOKINGS_KEY = 'sch-bookings';
const SVG = (path, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const COLUMNS_ICON = '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>';
const GRID_ICON = '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>';
const PIN_ICON = '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>';
/** How busy a day is, for its count's colour: 1 visit green, 2 to 4 yellow, 5 or more red. */
const countLevel = (n) => n >= 5 ? 'busy' : n >= 2 ? 'some' : 'one';

/**
 * The month as rounded day tiles: each day with visits carries a count that grows into the tile on hover. The switch
 * beside the title opens Schedule, the month's visits as cards; hovering a day brings that day's visits to the top.
 */
function monthBoard(p, byDay, now, link, canAssign) {
  const open = localStorage.getItem(BOOKINGS_KEY) !== '0';
  const [name, year] = p.title.split(' ');
  const tile = (d) => {
    const visits = byDay.get(d) || [];
    const out = !d.startsWith(p.month);
    const cls = ['sch-tile', out && 'out', weekday(d) >= 5 && 'wkend', d === now && 'now', visits.length && 'has'].filter(Boolean).join(' ');
    return `<a class="${cls}" href="${link({ view: 'day', date: d })}" data-day="${d}" aria-label="${fmtDate(d)}${visits.length ? ', ' + plural(visits.length, 'visit') : ''}, day view">` +
      `${out ? '' : `<b>${String(Number(d.slice(8))).padStart(2, '0')}</b>`}${visits.length ? `<span class="sch-count ${countLevel(visits.length)}" aria-hidden="true">${visits.length}</span>` : ''}</a>`;
  };
  const days = [...byDay.keys()].filter((d) => d.startsWith(p.month)).sort();
  const cards = days.map((d) => `<div class="sch-bk-day" data-day="${d}">${byDay.get(d).map((v, i) => `
    <div class="sch-bk" data-n="${i}">
      <a class="sch-bk-link" href="#scheduler/visit/${v.id}">
        <span class="sch-bk-top"><span>${esc(longDate(d, { weekday: 'short', day: 'numeric', month: 'short' }))}</span></span>
        <b>${esc(v.clientName)}</b>
        <span class="sch-bk-who">${esc(v.requestNo)}${v.priority === 'URGENT' ? ' · Urgent' : ''}${STATE[v.state] ? ' · ' + STATE[v.state][0] : ''}</span>
        <span class="sch-bk-where">${SVG(PIN_ICON)}${esc(joinedPlace(v))}</span>
      </a>
      <span class="sch-bk-side">${engineerSlot(v, canAssign)}</span>
    </div>`).join('')}</div>`).join('');
  return `<div class="sch-board${open ? ' open' : ''}" data-board>
    <section class="sch-month" aria-label="${esc(p.title)}">
      <div class="sch-month-head"><h2>${esc(name)} <span>${esc(year)}</span></h2>
        <button type="button" class="sch-switch" data-bookings aria-pressed="${open}" title="Show or hide Schedule" aria-label="Schedule beside the calendar">
          ${SVG(COLUMNS_ICON)}${SVG(GRID_ICON)}<i class="sch-knob" aria-hidden="true"></i></button></div>
      <div class="sch-week">${WEEK.map((d) => `<span>${d.toUpperCase()}</span>`).join('')}</div>
      <div class="sch-days">${p.days.map(tile).join('')}</div>
    </section>
    <aside class="sch-bookings" aria-label="Schedule">
      <div class="sch-bk-head"><h2>Schedule</h2></div>
      <div class="sch-bk-list" data-bk>${cards || `<p class="sch-bk-none">No visits booked in ${esc(p.title)}.</p>`}</div>
    </aside>
  </div>`;
}

const joinedPlace = (v) => [v.clientCity, plural(v.machines, 'machine')].filter(Boolean).join(' · ');

const PERSON_ICON = '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"/>';

/** A Schedule card's corner: the engineer's name, or for Admin and the Technical Manager an Assign button. */
const engineerSlot = (v, canAssign) => v.engineer
  ? `<span class="sch-bk-eng" title="Engineer">${SVG(PERSON_ICON)}${esc(v.engineer)}</span>`
  : canAssign && ['BOOKED', 'MISSED'].includes(v.state)
    ? `<button type="button" class="btn sm sch-bk-assign" data-assign-visit="${v.id}" aria-label="Assign an engineer to ${esc(v.requestNo)}">${SVG(PERSON_ICON)}Assign engineer</button>`
    : badge('Engineer to assign', 'amber');

/**
 * Assigns an engineer from a Schedule card, the same way as the Engineers tab. When the engineer's certificate is not
 * valid on the visit date the server asks again; the warning and its tick box show, and the next Assign keeps them on.
 */
function assignEngineer(v, people, items) {
  if (!v) return;
  const busy = new Set(items.filter((x) => x.visitDate === v.visitDate && x.engineerId && x.id !== v.id).map((x) => x.engineerId));
  const choices = Object.fromEntries(people.map((e) => [' ' + e.id, e.name + (busy.has(e.id) ? ' (busy that day)' : '')]));
  modal({
    title: 'Assign engineer', submit: 'Assign',
    body: `<p class="sub">${esc(v.clientName)} · ${esc(v.requestNo)} · ${fmtDate(v.visitDate)}</p>` +
      (people.length ? field('engineerId', 'Engineer', select('engineerId', options(choices, '', 'Choose engineer')), { required: true })
        : empty('No active engineers. Add one in Staff Management')) + ackField,
    onSubmit: async ({ engineerId }) => {
      const id = numberOf((engineerId || '').trim());
      if (!id) refuse('engineerId', 'Choose an engineer');
      const form = $('#modal form');
      try {
        const r = await put(`/api/scheduler/visits/${v.id}/engineer`,
          { engineerId: id, version: v.version, reason: 'Assigned from Scheduler', acknowledge: $('#sch-ack', form).checked });
        done('assigned', r);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (err) {
        if (err.field === 'acknowledge') $('[data-field="acknowledge"]', form).hidden = false;
        throw err;
      }
    }
  });
  // A new engineer needs its own look at the warning.
  const form = $('#modal form');
  form.elements.engineerId?.addEventListener('change', () => {
    $('#sch-ack', form).checked = false;
    $('[data-field="acknowledge"]', form).hidden = true;
  });
}

/** The Schedule switch, and the hovered day's visits gliding to the top of the list (and back when it is left). */
function wireBoard(box) {
  const board = $('[data-board]', box);
  const list = $('[data-bk]', board);
  const switcher = $('[data-bookings]', board);
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  switcher.addEventListener('click', () => {
    const open = !board.classList.contains('open');
    board.classList.toggle('open', open);
    switcher.setAttribute('aria-pressed', String(open));
    localStorage.setItem(BOOKINGS_KEY, open ? '1' : '0');
  });
  const groups = $$('.sch-bk-day', list);
  if (!groups.length) return;
  let lifted = null;
  // FLIP: note where each group is, reorder, then slide each from its old place to its new one.
  const arrange = (day) => {
    if (day === lifted) return;
    lifted = day;
    const before = new Map(groups.map((g) => [g, g.getBoundingClientRect().top]));
    const order = day ? [...groups.filter((g) => g.dataset.day === day), ...groups.filter((g) => g.dataset.day !== day)] : groups;
    list.append(...order);
    groups.forEach((g) => g.classList.toggle('lit', g.dataset.day === day));
    if (day) list.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    if (calm()) return;
    groups.forEach((g) => {
      const dy = before.get(g) - g.getBoundingClientRect().top;
      if (dy) g.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    if (day) $$('.sch-bk', groups.find((g) => g.dataset.day === day)).forEach((card, i) => card.animate(
      [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: i * 50, easing: 'ease-out', fill: 'backwards' }));
  };
  $('.sch-days', board).addEventListener('pointerover', (e) => {
    const tile = e.target.closest('.sch-tile.has');
    arrange(tile ? tile.dataset.day : null);
  });
  $('.sch-days', board).addEventListener('pointerleave', () => arrange(null));
  $('.sch-days', board).addEventListener('focusin', (e) => {
    const tile = e.target.closest('.sch-tile.has');
    if (tile) arrange(tile.dataset.day);
  });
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
const chip = (v, more) => `<div class="sch-chip ${chipTone(v)}"><a href="#scheduler/visit/${v.id}" title="${esc([v.requestNo, v.clientCity].filter(Boolean).join(' · '))}"><b>${esc(v.clientName)}</b><small>${esc(v.engineer || 'Engineer to assign')}${STATE[v.state] ? ' · ' + STATE[v.state][0] : ''}</small>${more ? `<small>${esc(v.clientCity)} · ${plural(v.machines, 'machine')}</small>` : ''}</a></div>`;

/**
 * The visit's state, worked out by the server from the request and its machines. A visit still ahead shows its
 * request's status, which stays NEW in Service until an engineer is assigned.
 */
const STATE = {
  MISSED: ['Missed', 'red'], STARTED: ['Started', 'amber'], PARTLY_DONE: ['Partly done', 'amber'], DONE: ['Done', 'green'],
  CANCELLED: ['Visit cancelled', 'grey'], REQUEST_CANCELLED: ['Request cancelled', 'grey']
};
const visitBadge = (v) => STATE[v.state] ? badge(...STATE[v.state])
  : v.engineer ? statusBadge('SCHEDULED') : badge('Engineer to assign', 'amber');
const chipTone = (v) => ({ MISSED: 'missed', DONE: 'done', STARTED: 'started', PARTLY_DONE: 'partly' })[v.state] || (v.engineer ? '' : 'pending');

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
async function bookPage(box, q, close) {
  const id = (name) => /^\d+$/.test(q.get(name) || '') ? q.get(name) : '';
  const wanted = id('request');
  const o = await get('/api/scheduler/options' + query({ requestId: wanted }));
  const waiting = Object.fromEntries(o.requests.map((r) => [' ' + r.id, `${r.requestNo} · ${[r.clientName, r.clientCity].filter(Boolean).join(', ')} · ${plural(r.machines, 'machine')}${r.priority === 'URGENT' ? ' · URGENT' : ''}`]));
  // A Technical Manager can't raise a request (Service's rule), so books waiting requests only.
  let mode = wanted || !o.canRequest ? 'request' : 'new';
  let client = null;
  if (mode === 'new' && id('client')) {
    client = await get(`/api/clients/${id('client')}`);
    if (!client.active) client = null;
  }
  const machineWanted = Number(id('equipment')) || null;

  box.innerHTML = '<h3 class="sch-dialog-title">Schedule visit</h3>' +
    (wanted && !waiting[' ' + wanted] ? `<div class="note amber">This request is not waiting for a visit. ${o.canRequest ? 'Choose another or book a new visit.' : 'Choose another.'}</div>` : '') +
    (o.canRequest ? `<div class="toggle sch-mode">
      <a href="#" data-mode="new">New visit</a>
      <a href="#" data-mode="request">Waiting requests (${o.requests.length})</a></div>` : '') +
    `<form class="form crm-form" novalidate>
      <div class="wide" data-part="new">
        ${field('clientId', 'Client Name', '<div data-client></div>', { wide: true, required: true })}
        <div class="f wide" data-field="items"><label>Machines <i>*</i></label><div data-machines></div><div class="err" role="alert"></div></div>
        ${field('serviceType', 'Service', select('serviceType', options(SERVICE_TYPES, 'QA_TEST')))}
        ${field('priority', 'Priority', select('priority', options({ NORMAL: 'Normal', URGENT: 'Urgent' }, 'NORMAL')))}
        ${field('notes', 'Notes for the visit', textarea('notes', '', 'rows="2" maxlength="2000" placeholder="Contact person, timing the hospital asked for…"'), { wide: true })}
      </div>
      <div class="wide" data-part="request">
        ${o.requests.length ? field('requestId', 'Request ID', select('requestId', options(waiting, wanted && waiting[' ' + wanted] ? ' ' + wanted : '', 'Choose a waiting request')), { required: true, wide: true }) +
            '<div class="f wide" data-field="machines" hidden><label>Machines on this visit <i>*</i></label><div data-req-machines></div><div class="err" role="alert"></div></div>'
          : empty(o.canRequest ? 'No request is waiting for a visit. Book a new visit instead' : 'No request is waiting for a visit')}
      </div>
      ${field('visitDate', 'Visit date', input('visitDate', '', `type="date" min="${today()}"`), { required: true, hint: 'The date the hospital confirmed' })}
      <div class="form-actions"><button type="button" class="btn" data-close>Close</button><button class="btn pri">Book visit</button></div></form>`;

  $$('[data-close]', box).forEach((b) => b.addEventListener('click', close));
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
  // A waiting request: its machines, to pick which ones this visit covers (SC-10). Those on another visit or done can't be picked.
  const reqBox = $('[data-req-machines]', form);
  let reqAsked = 0;
  const pickRequest = async () => {
    const chosen = numberOf((form.elements.requestId?.value || '').trim());
    const mine = ++reqAsked;
    if (!reqBox) return;
    reqBox.closest('[data-field]').hidden = !chosen;
    if (!chosen) { reqBox.innerHTML = ''; return; }
    await load(reqBox, async () => {
      const list = await get(`/api/scheduler/requests/${chosen}/machines`);
      if (mine !== reqAsked) return;
      reqBox.innerHTML = list.map((m) => `<label class="machine${m.free ? '' : ' off'}"><input type="checkbox" data-req-machine="${m.id}" ${m.free ? 'checked' : 'disabled'}>
        ${modality(m.modality)}<b>${esc(m.serialNo)}</b><span>${esc(makeModel(m))}</span>${m.free ? '' : `<small>${m.finished ? 'Done' : m.visitDate ? `On the visit of ${fmtDate(m.visitDate)}` : 'Work started'}</small>`}</label>`).join('');
    }, 2);
  };
  form.elements.requestId?.addEventListener('change', pickRequest);
  pickRequest();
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
      ? { requestId: numberOf(v.requestId), equipmentIds: $$('[data-req-machine]:checked', form).map((b) => Number(b.dataset.reqMachine)), visitDate: v.visitDate }
      : { clientId: client ? client.id : null, equipmentIds: $$('[data-machine]:checked', list).map((b) => Number(b.dataset.machine)), serviceType: v.serviceType, priority: v.priority, notes: v.notes, visitDate: v.visitDate };
    busy($('.btn.pri', form), async () => {
      if (mode === 'request' && body.requestId && reqBox && !body.equipmentIds.length) refuse('machines', 'Pick at least one machine');
      const r = await post('/api/scheduler/visits', body);
      toast(`${r.requestNo} booked for ${fmtDate(v.visitDate)}. Assign the engineer in Staff Management`);
      const next = 'scheduler' + query({ view: 'day', date: v.visitDate });
      // Already on that day: the address does not change, so draw the calendar again to show the new visit.
      if (location.hash === '#' + next) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else go(next);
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
    `<div class="split even"><div><h3>Visit</h3>${facts([['Client Name', v.clientName], ['Request ID', v.requestNo], ['Date', fmtDate(v.visitDate)], ['Engineer', v.engineer || 'To be assigned'], ['City', v.clientCity], ['Staff task', v.staffTaskRef]])}${engineerNote(v)}
      <h3>Machines on this visit</h3>${table(['Modality', 'Serial no.', 'Make / model', 'Status'], (v.machineList || []).map((m) => `<tr><td>${modality(m.modality)}</td>
        <td><a href="#equipment-register/${m.id}"><b>${esc(m.serialNo)}</b></a></td><td>${esc(makeModel(m) || '–')}</td><td>${itemBadge(m.itemStatus)}</td></tr>`))}</div>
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
  if (!v.canChange && !v.canAssign && !['BOOKED', 'MISSED'].includes(v.state)) return '';
  if (!v.engineer) {
    return `<div class="note amber">No engineer yet. ${v.canAssign ? `<a href="#staff-management?visit=${v.id}">Assign one in Staff Management</a>` : 'Admin or the Technical Manager assign one in Staff Management.'}</div>`;
  }
  return v.canAssign ? `<p class="sub"><a href="#staff-management?visit=${v.id}">Change the engineer in Staff Management</a></p>` : '';
}

/* ---------- Engineers: who is where, and assigning ---------- */

/** One week, Monday to Sunday: each engineer's visits, and the booked visits still waiting for an engineer. */
async function engineersPage(box, q) {
  const anchor = isDate(q.get('date')) ? q.get('date') : today();
  const start = addDays(anchor, -weekday(anchor));
  const end = addDays(start, 6);
  const [data, people] = await Promise.all([
    get('/api/scheduler/visits' + query({ from: start, to: end })),
    get('/api/scheduler/engineers').catch(() => null)
  ]);
  const link = (date) => '#scheduler/engineers' + query({ date });
  const head = pageHead('Scheduler', bookButton(data.canBook)) + tabs('engineers', data.canBook) +
    `<div class="sch-bar"><a class="btn sm" href="${link(addDays(start, -7))}" aria-label="Previous week">‹</a><h3>${fmtDate(start)} – ${fmtDate(end)}</h3>
      <a class="btn sm" href="${link(addDays(start, 7))}" aria-label="Next week">›</a><a class="btn sm" href="${link('')}">This week</a></div>`;
  if (!people) { box.innerHTML = head + warning('Only Admin or the Technical Manager can assign engineers.'); return; }

  const visits = data.items.filter((v) => !v.cancelledAt);
  const open = visits.filter((v) => ['NEW', 'SCHEDULED'].includes(v.status));
  const waiting = open.filter((v) => !v.engineer);
  const busyOn = (date, except) => new Set(visits.filter((v) => v.visitDate === date && v.engineerId && v.id !== except).map((v) => v.engineerId));
  const place = (v) => [v.clientCity, plural(v.machines, 'machine')].filter(Boolean).join(' · ');

  const waitingRows = waiting.map((v) => {
    const busy = busyOn(v.visitDate, v.id);
    const choices = Object.fromEntries(people.map((e) => [' ' + e.id, e.name + (busy.has(e.id) ? ' (busy that day)' : '')]));
    return `<tr><td>${fmtDate(v.visitDate)}</td><td><a href="#scheduler/visit/${v.id}"><b>${esc(v.clientName)}</b></a><small>${esc(place(v))}</small></td>
      <td>${esc(v.requestNo)}${v.priority === 'URGENT' ? ' ' + badge('Urgent', 'red') : ''}</td>
      <td><select data-pick="${v.id}" aria-label="Engineer for ${esc(v.requestNo)}">${options(choices, '', 'Choose engineer')}</select></td>
      <td><button class="btn pri sm" data-assign="${v.id}">Assign</button></td></tr>`;
  });
  const cards = people.map((e) => {
    const mine = visits.filter((v) => v.engineerId === e.id).sort((a, b) => a.visitDate.localeCompare(b.visitDate));
    return `<div class="sch-eng"><div class="sch-eng-top"><b>${esc(e.name)}</b><span class="sub">${mine.length ? plural(mine.length, 'visit') : 'Free this week'}</span></div>
      ${mine.map((v) => `<a class="sch-eng-visit" href="#scheduler/visit/${v.id}"><span>${esc(longDate(v.visitDate, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
        <b>${esc(v.clientName)}</b><small>${esc(place(v))} · ${esc(v.requestNo)}</small></a>`).join('')}</div>`;
  }).join('');

  box.innerHTML = head + '<div data-caution></div>' +
    `<section class="sch-assign"><header><h3>Pending Assignment</h3><span class="sch-assign-n${waiting.length ? '' : ' none'}">${waiting.length}</span></header>` +
    (waiting.length ? table(['Visit Date', 'Client Name', 'Request ID', 'Engineer', 'Action'], waitingRows) : empty('Every booked visit this week has an engineer')) +
    `</section><h3>Engineers</h3><div class="sch-engs">${cards || empty('No active engineers')}</div>`;

  const caution = (text) => { $('[data-caution]', box).innerHTML = text ? warning(text) : ''; };
  const send = (v, engineerId, acknowledge) => put(`/api/scheduler/visits/${v.id}/engineer`,
    { engineerId, version: v.version, reason: 'Assigned from Scheduler', acknowledge });
  onClick(box, '[data-assign]', async (button) => {
    const v = waiting.find((x) => x.id === Number(button.dataset.assign));
    const engineerId = numberOf($(`[data-pick="${v.id}"]`, box).value.trim());
    if (!engineerId) { caution('Choose an engineer first.'); return; }
    caution('');
    try {
      const r = await send(v, engineerId, false);
      done('assigned', r);
      load(box, () => engineersPage(box, q));
    } catch (err) {
      if (err.field === 'acknowledge') {
        modal({ title: 'Certificate warning', submit: 'Assign anyway', body: warning(err.message),
          onSubmit: async () => { const r = await send(v, engineerId, true); done('assigned', r); load(box, () => engineersPage(box, q)); } });
      } else {
        caution(err.message);
      }
    }
  });
}

/* ---------- Renewal reminder ---------- */

const dueText = (days) => days == null ? badge('Never tested', 'red')
  : days < 0 ? badge(`Overdue ${plural(-days, 'day')}`, 'red') : badge(days === 0 ? 'Due today' : `Due in ${plural(days, 'day')}`, 'amber');

async function renewalsPage(box, q) {
  const days = [30, 60, 90].includes(Number(q.get('days'))) ? Number(q.get('days')) : 30;
  const r = await get('/api/scheduler/renewals' + query({ days }));
  const shown = r.cities.reduce((n, c) => n + c.machines.length, 0);
  // Remind shows WhatsApp and mail, which send the renewal template to the client's contact on record. A machine never
  // tested counts as due today (the server fills that in).
  const remind = (m) => `<button type="button" class="btn sm" data-remind>Remind</button><span class="sch-remind" hidden>${sendButtons({
    ...m, equipmentId: m.id, id: null
  }, { wa: WA_ICON, mail: MAIL_ICON })}</span><small data-last-reminded="${m.id}"></small>`;
  // One list of every machine due, the most urgent first (never tested, then overdue, then soonest due); the city is a
  // filter above it, with a search, and the list runs in pages like the others.
  const all = r.cities.flatMap((c) => c.machines.map((m) => ({ ...m, city: c.city })))
    .sort((a, b) => (a.daysLeft ?? -Infinity) - (b.daysLeft ?? -Infinity) || a.city.localeCompare(b.city) || a.clientName.localeCompare(b.clientName));
  const counts = all.reduce((n, m) => ({ ...n, [m.city]: (n[m.city] || 0) + 1 }), {});
  const cityList = Object.keys(counts).filter(Boolean).sort((a, b) => a.localeCompare(b));
  let city = cityList.includes(q.get('city')) ? q.get('city') : '';
  const daysHref = (d) => `#scheduler/renewals?days=${d}${city ? '&city=' + encodeURIComponent(city) : ''}`;
  box.innerHTML = pageHead('Renewal Reminder', `<div class="toggle">${[30, 60, 90].map((d) => `<a class="${d === days ? 'on' : ''}" data-days="${d}" href="${esc(daysHref(d))}">${d} days</a>`).join('')}</div>`) +
    tabs('renewals', true) +
    (shown < r.total ? `<div class="note amber">Showing the first ${shown} of ${r.total} machines</div>` : '') +
    (all.length ? `<div class="filters">${searchBox('Search client, serial or ULR no.')}<select data-city aria-label="City">${options(Object.fromEntries(cityList.map((c) => [c, `${c} (${counts[c]})`])), city, `All cities (${all.length})`)}</select></div><div data-list></div>`
      : empty(`No machine is due in the next ${days} days`));
  if (!all.length) return addTemplatesButton(box);
  const list = $('[data-list]', box);
  let page = 1;
  const draw = () => {
    const words = $('[data-search]', box).value.trim().toLowerCase();
    const rows = all.filter((m) => (!city || m.city === city) &&
      (!words || [m.clientName, m.serialNo, m.ulrNo, m.city, m.make, m.model].some((v) => String(v || '').toLowerCase().includes(words))));
    if (!rows.length) { list.innerHTML = empty('No machine matches'); return; }
    const pages = Math.ceil(rows.length / PAGE_SIZE);
    page = Math.min(Math.max(1, page), pages);
    list.innerHTML = `<div class="sub sch-ren-count">${plural(rows.length, 'machine')}${city ? ' in ' + esc(city) : ''}</div>` +
      table(['Client Name', 'City', 'Modality', 'Serial no.', 'ULR No.', 'Last QA', 'Next due', 'Status', 'Reminder'], rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => `<tr>
      <td><a href="#client-dashboard/${m.clientId}">${esc(m.clientName)}</a></td><td>${esc(m.city || '–')}</td><td>${modality(m.modality)}<small>${esc([m.make, m.model].filter(Boolean).join(' '))}</small></td>
      <td><a href="#equipment-register/${m.id}"><b>${esc(m.serialNo)}</b></a></td><td>${esc(m.ulrNo || '–')}</td><td>${fmtDate(m.lastQaDate)}</td><td>${fmtDate(m.nextDueDate)}</td>
      <td>${dueText(m.daysLeft)}${m.status === 'UNDER_REPAIR' ? ' ' + badge('Under repair', 'amber') : ''}</td><td>${remind(m)}</td></tr>`)) +
      pager({ total: rows.length, pageSize: PAGE_SIZE, page });
    list.querySelectorAll('[data-remind]').forEach((b) => b.addEventListener('click', () => {
      b.hidden = true;
      b.nextElementSibling.hidden = false;
    }));
    onClick(list, '[data-go]', (button) => { page = Number(button.dataset.go); draw(); list.scrollIntoView({ block: 'nearest' }); });
    showLastReminded(list);
  };
  $('[data-city]', box).addEventListener('change', (e) => {
    city = e.target.value;
    page = 1;
    $$('[data-days]', box).forEach((a) => a.setAttribute('href', daysHref(Number(a.dataset.days))));
    draw();
  });
  $('[data-search]', box).addEventListener('input', debounce(() => { page = 1; draw(); }, 200));
  wireSendButtons(box, 'RENEWAL');
  draw();
  addTemplatesButton(box);
}

function addTemplatesButton(box) {
  const templates = document.createElement('button');
  templates.type = 'button';
  templates.className = 'btn';
  templates.textContent = 'Message templates';
  templates.addEventListener('click', () => openTemplates('RENEWAL', 'Renewal reminders'));
  $('.toggle', box)?.after(templates);
}

/* ---------- History ---------- */

/**
 * The engineer's work status, as the engineer updates it in Staff Management (StaffGateway.workStatuses). Until that
 * module is connected the server sends none, and a visit with an engineer shows "Not started".
 */
const WORK = { NOT_STARTED: ['Not started', 'grey'], IN_PROGRESS: ['In progress', 'amber'], ON_HOLD: ['On hold', 'red'], COMPLETED: ['Completed', 'green'] };
const workStatus = (v) => {
  if (v.cancelledAt || v.state === 'REQUEST_CANCELLED' || !v.engineer) return '<span class="sub">–</span>';
  const [label, tone] = WORK[v.workStatus || 'NOT_STARTED'] || [v.workStatus, 'grey'];
  return badge(label, tone);
};

async function historyPage(box) {
  const first = await get('/api/scheduler/history');
  // The same list look as the Client Dashboard: full-width search, column lines, an Actions column and pages of ten.
  box.innerHTML = pageHead('Scheduling History', bookButton(first.canBook)) + tabs('history', first.canBook) +
    `<div class="filters">${searchBox('Search request no., client or engineer  ( / )')}</div><div class="sch-history" data-list></div>`;
  const list = $('[data-list]', box);
  let asked = 0;
  let items = [];
  let page = 1;
  const draw = () => {
    if (!items.length) { list.innerHTML = empty('No visits found'); return; }
    const pages = Math.ceil(items.length / PAGE_SIZE);
    page = Math.min(Math.max(1, page), pages);
    const rows = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    list.innerHTML = `<div class="wide-list sch-hist-list">${table(['Visit date', 'Client name', 'Request ID', 'Engineer', 'Status', 'Work status', 'Actions'], rows.map((v) => `<tr>
      <td>${fmtDate(v.visitDate)}</td>
      <td><a class="sch-hist-client" href="#scheduler/visit/${v.id}"><b>${esc(v.clientName)}</b><small>${esc(v.clientCity)}</small></a></td>
      <td>${esc(v.requestNo)}</td><td>${esc(v.engineer || 'To be assigned')}</td>
      <td>${visitBadge(v)}${v.cancelledAt ? `<small>${esc(v.cancelReason)}</small>` : ''}</td>
      <td>${workStatus(v)}</td>
      <td class="act-cell">${v.canCancel ? `<button class="btn sm" data-cancel="${v.id}">Cancel</button>` : '<span class="sub">–</span>'}</td></tr>`))}</div>` +
      pager({ total: items.length, pageSize: PAGE_SIZE, page });
    // Every redraw makes new buttons, so they are wired here.
    onClick(list, '[data-cancel]', (button) => cancelVisit(items.find((v) => v.id === Number(button.dataset.cancel)), refresh));
    onClick(list, '[data-go]', (button) => { page = Number(button.dataset.go); draw(); list.scrollIntoView({ block: 'nearest' }); });
  };
  const show = (r) => { items = r.items; draw(); };
  show(first);
  const box2 = $('[data-search]', box);
  const refresh = () => {
    const mine = ++asked;
    load(list, async () => {
      const found = await get('/api/scheduler/history' + query({ q: box2.value.trim() }));
      if (mine === asked) { page = 1; show(found); }
    }, 3);
  };
  box2.addEventListener('input', debounce(refresh));
}
