/*
 * A hospital's timeline: the strip under its details and the Timeline tab. Both draw the same answer of
 * GET /api/clients/{id}/timeline, and both are drawn again after every change, so they always agree.
 */
import { $, $$, MODALITIES, can, esc, field, fmtDate, get, input, modal, options, plural, post, select, textarea, toast } from '../core.js';
import { lineWindow, monthTicks, requestBars, stacks, todayLeft } from '../widgets/hospital-line.js';
import { load } from './shared.js';

const ICON = {
  CALL: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  MEETING: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 0 1 5 6"/>',
  NOTE: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',
  REQUEST: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  VISIT: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  REPORT: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  CLOSED: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  REFUSED: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  DUE: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  NABH: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z"/>',
  MACHINE: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
  CLIENT: '<path d="M4 21V8l6-4 6 4v13M16 21V11h4v10M8 10h4M8 14h4M8 18h4"/>'
};
const KINDS = { CALL: 'Call', MEETING: 'Meeting / visit', NOTE: 'Note' };
const svg = (key) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[key]}</svg>`;
const machineOf = (e) => e.machine ? `${esc(MODALITIES[e.modality] || e.modality)} <b>${esc(e.machine)}</b>` : '';

/** What one event says, its icon and colour. Used by the strip, its tooltip and the Timeline tab alike. */
function describe(e, today) {
  const past = e.day < today;
  const soon = !past && e.day <= addDays(today, 60);
  const by = e.by ? ` · ${esc(e.by)}` : '';
  switch (e.type) {
    case 'CLIENT_ADDED': return { icon: 'CLIENT', tone: '', title: `Client added as <b>${esc(e.title)}</b>` };
    case 'MACHINE_ADDED': return { icon: 'MACHINE', tone: '', title: `Machine added: ${machineOf(e)}`, link: `#equipment-register/${e.equipmentId}` };
    case 'REQUEST_RAISED': return { icon: 'REQUEST', tone: 'blue', title: `Request <b>${esc(e.title)}</b> raised${e.detail === 'URGENT' ? ' · urgent' : ''}`, sub: by, link: `#service/${e.requestId}` };
    case 'REQUEST_COMPLETED': return { icon: 'CLOSED', tone: 'green', title: `Request <b>${esc(e.title)}</b> completed`, link: `#service/${e.requestId}` };
    case 'REQUEST_CANCELLED': return { icon: 'REFUSED', tone: 'red', title: `Request <b>${esc(e.title)}</b> cancelled`, reason: e.reason, link: `#service/${e.requestId}` };
    case 'VISIT': return e.planned && past
      ? { icon: 'VISIT', tone: 'red', title: `Visit planned for this day did not happen (${esc(e.title)})`, sub: e.detail ? ` · ${esc(e.detail)}` : '', link: `#service/${e.requestId}`, missed: true }
      : { icon: 'VISIT', tone: e.planned ? 'blue' : '', planned: e.planned, title: `${e.planned ? 'Visit planned' : 'Visit'} for <b>${esc(e.title)}</b>`, sub: e.detail ? ` · ${esc(e.detail)}` : '', link: `#service/${e.requestId}` };
    case 'REPORT_ISSUED': return { icon: 'REPORT', tone: 'green', title: `Report <b>${esc(e.title)}</b> issued · ${machineOf(e)}`, link: `#equipment-register/${e.equipmentId}` };
    case 'NOT_TESTED': return { icon: 'REFUSED', tone: 'red', title: `Not tested: ${machineOf(e)} (${esc(e.title)})`, reason: e.reason, sub: by, link: `#service/${e.requestId}` };
    case 'ACTIVITY': return {
      icon: e.detail, tone: e.planned ? (past ? 'red' : 'amber') : '', planned: e.planned,
      title: `${e.planned ? 'Follow-up ' + KINDS[e.detail].toLowerCase() : KINDS[e.detail]}${e.machine ? ' · ' + machineOf(e) : ''}`,
      reason: e.title, sub: by, activityId: e.activityId, missed: e.planned && past
    };
    case 'QA_DUE': return past
      ? { icon: 'DUE', tone: 'red', title: `QA was due · ${machineOf(e)} · not done`, reason: e.reason, sub: e.detail ? ` · booked in ${esc(e.detail)}` : '', link: `#equipment-register/${e.equipmentId}`, missed: true, equipmentId: e.equipmentId, needsReason: !e.reason }
      : { icon: 'DUE', tone: soon ? 'amber' : 'green', planned: true, title: `QA due · ${machineOf(e)}`, sub: e.detail ? ` · booked in ${esc(e.detail)}` : '', link: `#equipment-register/${e.equipmentId}` };
    case 'NABH_ASSESSMENT': return { icon: 'NABH', tone: past ? '' : 'amber', planned: !past, title: `NABH assessment${e.title ? ' · ' + esc(e.title) : ''}` };
    default: return { icon: 'NOTE', tone: '', title: esc(e.type) };
  }
}

const addDays = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
const chip = (d) => `<span class="hl-ico${d.tone ? ' t-' + d.tone : ''}${d.planned ? ' planned' : ''}">${svg(d.icon)}</span>`;

/** One event as a line: icon, what happened, when and who, the reason, and what can be done about it. */
function eventLine(e, today) {
  const d = describe(e, today);
  const actions = can.logActivity() ? [
    d.needsReason ? `<button type="button" class="btn sm" data-reason="${e.equipmentId}">Add reason</button>` : '',
    d.activityId && d.planned ? `<button type="button" class="btn sm" data-done="${d.activityId}">Mark done</button>` : ''
  ].join('') : '';
  return `<div class="hl-ev">${chip(d)}<div><div>${d.link ? `<a href="${d.link}">${d.title}</a>` : d.title}</div>
    <small>${fmtDate(e.day)}${d.sub || ''}</small>
    ${d.reason ? `<q>${esc(d.reason)}</q>` : d.needsReason ? '<q class="none">No reason recorded yet</q>' : ''}
    ${actions ? `<div class="hl-act">${actions}</div>` : ''}</div></div>`;
}

/**
 * Mounts the strip into `host` and returns { list(pane) } for the Timeline tab. Logging an activity, marking a
 * follow-up done or giving a reason fetches the timeline again and redraws both.
 */
export function hospitalTimeline(host, c) {
  const state = { data: null, months: 6, list: null, pinned: false };

  const refresh = async () => {
    state.data = await get(`/api/clients/${c.id}/timeline`);
    if (host.isConnected) drawStrip();
    if (state.list && state.list.isConnected) drawList(state.list);
  };

  function drawStrip() {
    const { today, items } = state.data;
    const { from, to } = lineWindow(today, state.months);
    const month = today.slice(0, 7);
    const thisMonth = items.filter((e) => e.day && e.day.startsWith(month) && e.day <= today);
    const reports = thisMonth.filter((e) => e.type === 'REPORT_ISSUED').length;
    const contacts = thisMonth.filter((e) => e.type === 'ACTIVITY' && !e.planned).length;
    const next = items.filter((e) => e.day >= today && (e.planned || e.type === 'QA_DUE')).sort((a, b) => a.day.localeCompare(b.day))[0];
    const missed = items.filter((e) => describe(e, today).missed);
    // Icons closer than about one icon's width share a stack, so none hides another.
    const gap = 44 / Math.max(540, host.clientWidth - 32) * 100;
    const all = stacks(items, from, to, gap);
    host.innerHTML = `<section class="hl" aria-label="Timeline of ${esc(c.name)}">
      <div class="hl-head"><b>Timeline</b>
        <span class="hl-sum">This month: ${plural(reports, 'report')} issued · ${contacts} ${contacts === 1 ? 'call, meeting or note' : 'calls, meetings or notes'}${next ? ` · next: ${describe(next, today).title.replace(/<[^>]+>/g, '')} on ${fmtDate(next.day)}` : ''}</span>
        <span class="hl-zoom" role="group" aria-label="How many months">${[3, 6, 12].map((m) => `<button type="button" data-months="${m}" class="${m === state.months ? 'on' : ''}" aria-pressed="${m === state.months}">${m} months</button>`).join('')}</span>
        ${can.logActivity() && c.active ? '<button type="button" class="btn sm" data-log>+ Log activity</button>' : ''}
      </div>
      <div class="hl-scroll"><div class="hl-body">
        ${monthTicks(from, to).map((t) => `<span class="hl-month" data-left="${t.left}">${esc(t.label)}</span>`).join('')}
        <div class="hl-rail"></div>
        ${requestBars(items, from, to, today).map((b) => `<a class="hl-bar${b.open ? ' open' : ''}" href="#service/${b.requestId}" data-left="${b.left}" data-width="${b.width}" aria-label="Request ${b.open ? 'open' : 'closed'} ${fmtDate(b.start)} to ${fmtDate(b.end)}"></a>`).join('')}
        <span class="hl-today" data-left="${todayLeft(today, from, to)}"><i>Today</i></span>
        ${all.map((s, i) => {
          const shown = s.events.slice(-3).map((e) => describe(e, today));
          const worst = s.events.some((e) => describe(e, today).missed);
          return `<button type="button" class="hl-stack${worst ? ' warn' : ''}" data-stack="${i}" data-left="${s.left}" aria-label="${esc(fmtDate(s.day))}: ${s.events.length} ${s.events.length === 1 ? 'event' : 'events'}">${shown.map(chip).join('')}${s.events.length > 3 ? `<span class="hl-more">+${s.events.length - 3}</span>` : ''}</button>`;
        }).join('')}
      </div></div>
      <div class="hl-tip" role="tooltip" hidden></div>
      ${missed.length ? `<div class="hl-missed"><b>Not done</b>${missed.sort((a, b) => b.day.localeCompare(a.day)).map((e) => eventLine(e, today)).join('')}</div>` : ''}
    </section>`;
    // Positions are set here because the production CSP refuses style="" in HTML.
    $$('[data-left]', host).forEach((el) => {
      el.style.left = el.dataset.left + '%';
      if (el.dataset.width) el.style.width = el.dataset.width + '%';
    });
    wireStrip(all, today);
  }

  function wireStrip(all, today) {
    const tip = $('.hl-tip', host);
    let timer;
    const hide = () => { if (!state.pinned) tip.hidden = true; };
    const later = () => { clearTimeout(timer); timer = setTimeout(hide, 180); };
    const show = (button) => {
      clearTimeout(timer);
      const s = all[Number(button.dataset.stack)];
      tip.innerHTML = `<b class="hl-tip-day">${esc(fmtDate(s.day))}${s.events.length > 1 ? ` · ${s.events.length} events` : ''}</b>` +
        [...s.events].reverse().map((e) => eventLine(e, today)).join('');
      tip.hidden = false;
      const box = host.querySelector('.hl').getBoundingClientRect();
      const at = button.getBoundingClientRect();
      const width = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(at.left + at.width / 2 - box.left - width / 2, 8), box.width - width - 8) + 'px';
      tip.style.top = (at.bottom - box.top + 8) + 'px';
    };
    $$('.hl-stack', host).forEach((b) => {
      b.addEventListener('pointerenter', () => { if (!state.pinned) show(b); });
      b.addEventListener('pointerleave', later);
      b.addEventListener('focus', () => show(b));
      b.addEventListener('blur', later);
      b.addEventListener('click', () => {
        state.pinned = !(state.pinned && !tip.hidden && tip.dataset.for === b.dataset.stack);
        tip.dataset.for = b.dataset.stack;
        if (state.pinned) show(b); else tip.hidden = true;
      });
    });
    tip.addEventListener('pointerenter', () => clearTimeout(timer));
    tip.addEventListener('pointerleave', later);
    host.querySelector('.hl').addEventListener('keydown', (e) => { if (e.key === 'Escape') { state.pinned = false; tip.hidden = true; } });
    $$('[data-months]', host).forEach((b) => b.addEventListener('click', () => { state.months = Number(b.dataset.months); state.pinned = false; drawStrip(); }));
    const log = $('[data-log]', host);
    if (log) log.addEventListener('click', () => logActivity({}));
  }

  /** "Add reason" and "Mark done", wherever an event line shows them. */
  function wireActions(root) {
    root.addEventListener('click', async (e) => {
      const reason = e.target.closest('[data-reason]');
      const done = e.target.closest('[data-done]');
      if (reason) logActivity({ kind: 'NOTE', equipmentId: reason.dataset.reason });
      if (done) {
        done.disabled = true;
        try {
          await post(`/api/clients/${c.id}/activities/${done.dataset.done}/done`);
          toast('Marked done');
          await refresh();
        } catch (error) {
          done.disabled = false;
          toast(error.message, 'bad');
        }
      }
    });
  }

  async function logActivity({ kind = 'CALL', equipmentId = '' }) {
    const machines = (await get(`/api/equipment?clientId=${c.id}`)).items.filter((m) => m.status !== 'DECOMMISSIONED');
    // Keys start with "m" so the whole hospital stays first: number-like keys would be put before it.
    const forMachine = { '': 'The whole hospital', ...Object.fromEntries(machines.map((m) => ['m' + m.id, `${MODALITIES[m.modality]} ${m.serialNo}`])) };
    modal({
      title: equipmentId ? 'Why was the QA not done?' : `Log for ${c.name}`,
      submit: 'Save',
      body: `${field('kind', 'Type', select('kind', options(KINDS, kind)))}
        ${field('status', 'Status', select('status', options({ DONE: 'Done', PLANNED: 'Follow-up (planned)' }, 'DONE')))}
        ${field('date', 'Date', input('date', state.data.today, 'type="date"'), { required: true })}
        ${field('equipmentId', 'About', select('equipmentId', options(forMachine, equipmentId ? 'm' + equipmentId : '')))}
        ${field('body', equipmentId ? 'Reason' : 'What happened or is planned', textarea('body', '', `rows="3" maxlength="2000" placeholder="${equipmentId ? 'e.g. Room under renovation; hospital asked for 10 Dec' : 'e.g. Spoke to the RSO; visit fixed for 12 Dec'}"`), { required: true, wide: true })}`,
      onSubmit: async (v) => {
        await post(`/api/clients/${c.id}/activities`, {
          kind: v.kind, date: v.date, body: v.body, equipmentId: v.equipmentId ? Number(v.equipmentId.slice(1)) : null, planned: v.status === 'PLANNED'
        });
        toast('Saved to the timeline');
        await refresh();
      }
    });
  }

  function drawList(pane) {
    const { today, items } = state.data;
    const coming = items.filter((e) => e.day >= today && describe(e, today).planned).sort((a, b) => a.day.localeCompare(b.day));
    const rest = items.filter((e) => !coming.includes(e));
    pane.innerHTML = `<div class="hl-list">
      ${can.logActivity() && c.active ? '<div class="actions"><button type="button" class="btn" data-log>+ Log activity</button></div>' : ''}
      ${coming.length ? `<h4>Coming up</h4>${coming.map((e) => eventLine(e, today)).join('')}` : ''}
      <h4>History</h4>${rest.map((e) => eventLine(e, today)).join('')}</div>`;
    const log = $('[data-log]', pane);
    if (log) log.addEventListener('click', () => logActivity({}));
    if (!pane.dataset.wired) { wireActions(pane); pane.dataset.wired = '1'; }
  }

  wireActions(host);
  load(host, refresh, 3);
  return {
    list: async (pane) => {
      state.list = pane;
      if (!state.data) await refresh();
      drawList(pane);
    }
  };
}
