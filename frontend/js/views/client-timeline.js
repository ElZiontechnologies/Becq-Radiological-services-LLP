/*
 * A hospital's timeline: the strip under its details and the Timeline tab. Both draw the same answer of
 * GET /api/clients/{id}/timeline, and both are drawn again after every change, so they always agree.
 */
import { $, $$, MODALITIES, can, esc, field, fmtDate, get, input, modal, options, plural, post, select, textarea, toast } from '../core.js';
import {
  dayNum, lineWindow, panWindow, requestBars, stacks, timeTicks, todayLeft, windowLabel, zoomWindow
} from '../widgets/hospital-line.js';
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
    <small>${e.day === today && d.planned ? '<b class="hl-today-tag">Today</b> ' : ''}${fmtDate(e.day)}${d.sub || ''}</small>
    ${d.reason ? `<q>${esc(d.reason)}</q>` : d.needsReason ? '<q class="none">No reason recorded yet</q>' : ''}
    ${actions ? `<div class="hl-act">${actions}</div>` : ''}</div></div>`;
}

/**
 * Mounts the strip into `host` and returns { list(pane) } for the Timeline tab. Logging an activity, marking a
 * follow-up done or giving a reason fetches the timeline again and redraws both.
 */
export function hospitalTimeline(host, c) {
  const state = { data: null, view: null, stacks: [], list: null, pinned: false };

  const refresh = async () => {
    state.data = await get(`/api/clients/${c.id}/timeline`);
    if (host.isConnected) drawStrip();
    if (state.list && state.list.isConnected) drawList(state.list);
  };

  /** The frame: heading, zoom controls, the strip's body, the tooltip and the "Not done" list. */
  function drawStrip() {
    const { today, items } = state.data;
    if (!state.view) state.view = lineWindow(today, 6);
    const month = today.slice(0, 7);
    const thisMonth = items.filter((e) => e.day && e.day.startsWith(month) && e.day <= today);
    const reports = thisMonth.filter((e) => e.type === 'REPORT_ISSUED').length;
    const contacts = thisMonth.filter((e) => e.type === 'ACTIVITY' && !e.planned).length;
    const next = items.filter((e) => e.day >= today && (e.planned || e.type === 'QA_DUE')).sort((a, b) => a.day.localeCompare(b.day))[0];
    const missed = items.filter((e) => describe(e, today).missed);
    // Calls, meetings and visits still to come, the nearest first; one that is overdue is under "Not done".
    const scheduled = items.filter((e) => e.planned && e.day >= today && (e.type === 'ACTIVITY' || e.type === 'VISIT'))
      .sort((a, b) => a.day.localeCompare(b.day));
    host.innerHTML = `<section class="hl" aria-label="Timeline of ${esc(c.name)}">
      <div class="hl-head"><b>Timeline</b>
        <span class="hl-sum">This month: ${plural(reports, 'report')} issued · ${contacts} ${contacts === 1 ? 'call, meeting or note' : 'calls, meetings or notes'}${next ? ` · next: ${describe(next, today).title.replace(/<[^>]+>/g, '')} on ${fmtDate(next.day)}` : ''}</span>
        ${can.logActivity() && c.active ? '<button type="button" class="btn sm" data-schedule>+ Schedule</button><button type="button" class="btn sm" data-log>+ Log activity</button>' : ''}
      </div>
      <div class="hl-tools">
        <span class="hl-zoom" role="group" aria-label="Window">${[3, 6, 12].map((m) => `<button type="button" data-months="${m}">${m} months</button>`).join('')}</span>
        <span class="hl-zoom" role="group" aria-label="Zoom"><button type="button" data-zoom="0.6" aria-label="Zoom in">+</button><button type="button" data-zoom="1.6" aria-label="Zoom out">−</button></span>
        <span class="hl-range" aria-live="polite"></span>
        <small class="hl-hint">Scroll on the strip to zoom · drag to move · double-click to reset</small>
      </div>
      <div class="hl-scroll"><div class="hl-body" tabindex="0" aria-label="Timeline strip. Use + and − to zoom, the arrow keys to move."></div></div>
      <div class="hl-tip" role="tooltip" hidden></div>
      ${missed.length ? `<div class="hl-missed"><b>Not done</b>${missed.sort((a, b) => b.day.localeCompare(a.day)).map((e) => eventLine(e, today)).join('')}</div>` : ''}
      ${scheduled.length ? `<div class="hl-coming"><b>Scheduled</b>${scheduled.map((e) => eventLine(e, today)).join('')}</div>` : ''}
    </section>`;
    drawBody();
    wireStrip();
  }

  /**
   * The strip itself, for the window in state.view. Every position comes from the event's own date, so zooming only
   * spreads icons apart; it never moves one to another day. Icons closer than about one icon's width share a stack.
   */
  function drawBody() {
    const { today, items } = state.data;
    const { from, to } = state.view;
    const body = $('.hl-body', host);
    const gap = 44 / Math.max(540, body.clientWidth || host.clientWidth - 32) * 100;
    state.stacks = stacks(items, from, to, gap);
    body.innerHTML = `${timeTicks(from, to).map((t) => `<span class="hl-month${t.major ? '' : ' minor'}" data-left="${t.left}">${esc(t.label)}</span>`).join('')}
      <div class="hl-rail"></div>
      ${requestBars(items, from, to, today).map((b) => `<a class="hl-bar${b.open ? ' open' : ''}" href="#service/${b.requestId}" data-left="${b.left}" data-width="${b.width}" aria-label="Request ${b.open ? 'open' : 'closed'} ${fmtDate(b.start)} to ${fmtDate(b.end)}"></a>`).join('')}
      ${today >= from && today < to ? `<span class="hl-today" data-left="${todayLeft(today, from, to)}"><i>Today</i></span>` : ''}
      ${state.stacks.map((s, i) => {
        const shown = s.events.slice(-3).map((e) => describe(e, today));
        return `<button type="button" class="hl-stack" data-stack="${i}" data-left="${s.left}" data-first="${s.day}" data-last="${s.events[s.events.length - 1].day}" aria-label="${esc(fmtDate(s.day))}: ${s.events.length} ${s.events.length === 1 ? 'event' : 'events'}">${shown.map(chip).join('')}${s.events.length > 3 ? `<span class="hl-more">+${s.events.length - 3}</span>` : ''}</button>`;
      }).join('')}`;
    // Positions are set here because the production CSP refuses style="" in HTML.
    $$('[data-left]', body).forEach((el) => {
      el.style.left = el.dataset.left + '%';
      if (el.dataset.width) el.style.width = el.dataset.width + '%';
    });
    $('.hl-range', host).textContent = windowLabel(state.view);
    $$('[data-months]', host).forEach((b) => {
      const on = sameView(state.view, lineWindow(today, Number(b.dataset.months)));
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
  }

  const sameView = (a, b) => a.from === b.from && a.to === b.to;

  /** Zoom and move redraw only the body, at most once a frame. */
  let frame = 0;
  const setView = (view) => {
    state.view = view;
    state.pinned = false;
    $('.hl-tip', host).hidden = true;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (host.isConnected) drawBody(); });
  };

  function wireStrip() {
    const { today } = state.data;
    const body = $('.hl-body', host);
    const tip = $('.hl-tip', host);
    let timer;
    const hide = () => { if (!state.pinned) tip.hidden = true; };
    const later = () => { clearTimeout(timer); timer = setTimeout(hide, 180); };
    const show = (button) => {
      clearTimeout(timer);
      const s = state.stacks[Number(button.dataset.stack)];
      // A stack can hold nearby days; the heading then names the first and last, and each line its own date.
      const last = s.events[s.events.length - 1].day;
      const when = last === s.day ? fmtDate(s.day) : `${fmtDate(s.day)} – ${fmtDate(last)} · zoom in to spread them`;
      tip.innerHTML = `<b class="hl-tip-day">${esc(when)}${s.events.length > 1 ? ` · ${s.events.length} events` : ''}</b>` +
        [...s.events].reverse().map((e) => eventLine(e, today)).join('');
      tip.hidden = false;
      const box = host.querySelector('.hl').getBoundingClientRect();
      const at = button.getBoundingClientRect();
      const width = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(at.left + at.width / 2 - box.left - width / 2, 8), box.width - width - 8) + 'px';
      tip.style.top = (at.bottom - box.top + 8) + 'px';
    };
    // The body is redrawn on every zoom, so its buttons are reached through the body.
    const stackOf = (e) => e.target.closest('.hl-stack');
    body.addEventListener('pointerover', (e) => { const b = stackOf(e); if (b && !state.pinned && !drag.moved) show(b); });
    body.addEventListener('pointerout', (e) => { if (stackOf(e)) later(); });
    body.addEventListener('focusin', (e) => { const b = stackOf(e); if (b) show(b); });
    body.addEventListener('focusout', (e) => { if (stackOf(e)) later(); });
    body.addEventListener('click', (e) => {
      const b = stackOf(e);
      if (!b || drag.moved) return;
      state.pinned = !(state.pinned && !tip.hidden && tip.dataset.for === b.dataset.stack);
      tip.dataset.for = b.dataset.stack;
      if (state.pinned) show(b); else tip.hidden = true;
    });
    tip.addEventListener('pointerenter', () => clearTimeout(timer));
    tip.addEventListener('pointerleave', later);

    // Scroll on the strip zooms around the pointer, like a map; a trackpad pinch arrives as the same event.
    const anchorOf = (clientX) => {
      const r = body.getBoundingClientRect();
      return Math.min(Math.max((clientX - r.left) / r.width, 0), 1);
    };
    body.addEventListener('wheel', (e) => {
      e.preventDefault();
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const span = dayNum(state.view.to) - dayNum(state.view.from);
      if (sideways) setView(panWindow(state.view, e.deltaX / body.clientWidth * span));
      // One wheel notch (about 100) zooms by about a sixth; a fast trackpad can't jump more than a third at once.
      else setView(zoomWindow(state.view, Math.exp(Math.max(-0.35, Math.min(0.35, e.deltaY / 600))), anchorOf(e.clientX)));
    }, { passive: false });

    // Drag with the mouse to move through time. A drag is not a click on an icon.
    const drag = { x: 0, view: null, moved: false };
    body.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag.x = e.clientX;
      drag.view = state.view;
      drag.moved = false;
    });
    body.addEventListener('pointermove', (e) => {
      if (!drag.view) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 4) {
        drag.moved = true;
        // Once it is a drag, the strip keeps the pointer even when it leaves.
        body.setPointerCapture(e.pointerId);
        body.classList.add('dragging');
      }
      if (!drag.moved) return;
      const span = dayNum(drag.view.to) - dayNum(drag.view.from);
      setView(panWindow(drag.view, -dx / body.clientWidth * span));
    });
    const endDrag = () => {
      if (!drag.view) return;
      drag.view = null;
      body.classList.remove('dragging');
      // Let the click that ends a drag pass first, then clicks count again.
      setTimeout(() => { drag.moved = false; }, 0);
    };
    body.addEventListener('pointerup', endDrag);
    body.addEventListener('pointercancel', endDrag);
    body.addEventListener('dblclick', (e) => { if (!stackOf(e)) setView(lineWindow(today, 6)); });

    body.addEventListener('keydown', (e) => {
      const span = dayNum(state.view.to) - dayNum(state.view.from);
      const keys = {
        '+': () => setView(zoomWindow(state.view, 0.6)), '=': () => setView(zoomWindow(state.view, 0.6)),
        '-': () => setView(zoomWindow(state.view, 1.6)),
        ArrowLeft: () => setView(panWindow(state.view, -span / 6)), ArrowRight: () => setView(panWindow(state.view, span / 6)),
        Home: () => setView(lineWindow(today, 6))
      };
      if (keys[e.key] && !stackOf(e)) { e.preventDefault(); keys[e.key](); }
    });
    host.querySelector('.hl').addEventListener('keydown', (e) => { if (e.key === 'Escape') { state.pinned = false; tip.hidden = true; } });
    $$('[data-months]', host).forEach((b) => b.addEventListener('click', () => setView(lineWindow(today, Number(b.dataset.months)))));
    $$('[data-zoom]', host).forEach((b) => b.addEventListener('click', () => setView(zoomWindow(state.view, Number(b.dataset.zoom)))));
    const log = $('[data-log]', host);
    if (log) log.addEventListener('click', () => logActivity({}));
    const schedule = $('[data-schedule]', host);
    if (schedule) schedule.addEventListener('click', () => logActivity({ when: 'PLANNED' }));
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

  /**
   * Log something that happened, or schedule a call or visit. "Already done" takes today or an earlier date;
   * "Schedule for later" takes today or a later one and only a call or a meeting. A later date switches to scheduling.
   */
  async function logActivity({ kind = 'CALL', equipmentId = '', when = 'DONE' }) {
    const machines = (await get(`/api/equipment?clientId=${c.id}`)).items.filter((m) => m.status !== 'DECOMMISSIONED');
    // Keys start with "m" so the whole hospital stays first: number-like keys would be put before it.
    const forMachine = { '': 'The whole hospital', ...Object.fromEntries(machines.map((m) => ['m' + m.id, `${MODALITIES[m.modality]} ${m.serialNo}`])) };
    const today = state.data.today;
    modal({
      title: equipmentId ? 'Why was the QA not done?' : `Log or schedule for ${c.name}`,
      submit: 'Save',
      body: `${equipmentId ? '' : `<div class="seg" role="radiogroup" aria-label="When">
          <button type="button" role="radio" data-when="DONE">Already done</button>
          <button type="button" role="radio" data-when="PLANNED">Schedule for later</button></div>`}
        <input type="hidden" name="status" value="DONE">
        ${field('kind', 'Type', select('kind', options(KINDS, kind)))}
        ${field('date', 'Date', input('date', today, 'type="date"'), { required: true, hint: '' })}
        ${field('equipmentId', 'About', select('equipmentId', options(forMachine, equipmentId ? 'm' + equipmentId : '')))}
        ${field('body', equipmentId ? 'Reason' : 'What happened, or what is to be done', textarea('body', '', `rows="3" maxlength="2000" placeholder="${equipmentId ? 'e.g. Room under renovation; hospital asked for 10 Dec' : 'e.g. Call the RSO to fix the visit date'}"`), { required: true, wide: true })}`,
      onSubmit: async (v) => {
        const planned = v.status === 'PLANNED';
        await post(`/api/clients/${c.id}/activities`, {
          kind: v.kind, date: v.date, body: v.body, equipmentId: v.equipmentId ? Number(v.equipmentId.slice(1)) : null, planned
        });
        toast(planned ? `Scheduled for ${fmtDate(v.date)}` : 'Saved to the timeline');
        await refresh();
      }
    });
    const dialog = $('#modal form');
    const date = dialog.elements.date;
    const kindBox = dialog.elements.kind;
    const save = $('.btn.pri', dialog);
    const set = (mode) => {
      dialog.elements.status.value = mode;
      const planned = mode === 'PLANNED';
      $$('[data-when]', dialog).forEach((b) => {
        b.setAttribute('aria-checked', String(b.dataset.when === mode));
        b.classList.toggle('on', b.dataset.when === mode);
      });
      // Scheduling is for today ("to do today") or later; something done happened today or before.
      date.min = planned ? today : '';
      date.max = planned ? '' : today;
      if (planned && date.value < today) date.value = today;
      if (!planned && date.value > today) date.value = today;
      date.dispatchEvent(new Event('input'));
      [...kindBox.options].forEach((o) => { o.disabled = planned && o.value === 'NOTE'; });
      if (planned && kindBox.value === 'NOTE') kindBox.value = 'CALL';
      save.textContent = planned ? 'Schedule' : 'Save';
    };
    $$('[data-when]', dialog).forEach((b) => b.addEventListener('click', () => set(b.dataset.when)));
    date.addEventListener('change', () => { if (date.value > today && dialog.elements.status.value === 'DONE') set('PLANNED'); });
    set(when);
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
