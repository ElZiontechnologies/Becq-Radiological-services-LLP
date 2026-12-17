/* Open service requests as a review queue: New / Scheduled / In progress tabs, select rows, book a visit or cancel
   with a reason. A cancel swipes the row out at once and is sent five seconds later unless Undo is pressed. */
import { $, $$, api, can, esc, get, icon, plural, query, toast, undoToast } from '../core.js';

const TABS = [['NEW', 'New'], ['SCHEDULED', 'Scheduled'], ['IN_PROGRESS', 'In progress']];
const REASONS = ['Duplicate request', 'Client postponed', 'Machine not available', 'Raised by mistake'];
const MIN_REASON = 10; // the server refuses shorter cancel reasons
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const dayLabel = (day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(day + 'T00:00:00'));

// Looking for replies keeps the login alive, so it stops once nobody has touched the page for a while.
const WATCH_MS = 10_000;
const AWAY_MS = 25 * 60_000;
let touched = Date.now();
for (const event of ['pointerdown', 'pointermove', 'keydown']) {
  globalThis.addEventListener?.(event, () => { touched = Date.now(); }, { passive: true });
}

/** Builds the queue once; the dashboard moves the same element into each redraw, so its state survives filters. */
export function requestQueue() {
  const edit = can.editRequests();
  const el = document.createElement('div');
  el.className = 'rq';
  el.tabIndex = -1;
  el.innerHTML = `
    <div class="rq-head">
      <div class="rq-tabs" role="tablist" aria-label="Open service requests">
        ${TABS.map(([key, label]) => `<button type="button" role="tab" data-tab="${key}">${label}<span class="rq-count" data-count="${key}">0</span></button>`).join('')}
        <i class="rq-ink" aria-hidden="true"></i>
      </div>
      ${edit ? '<label class="rq-check rq-all"><input type="checkbox" data-all aria-label="Select all new requests"><i></i><span>All</span></label>' : ''}
    </div>
    <div class="rq-bulk" aria-hidden="true"><div><span data-selected aria-live="polite"></span>
      <button type="button" class="rq-btn" data-bulk-cancel>${icon('close')}Cancel</button></div></div>
    <div class="rq-list" data-list></div>
    <dialog class="rq-dialog" aria-labelledby="rq-dialog-title">
      <form method="dialog">
        <h3 id="rq-dialog-title">Cancel request</h3>
        <p>The reason is saved on the request. You can undo for five seconds.</p>
        <div class="rq-reasons">${REASONS.map((r) => `<button type="button" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <label>Reason<textarea name="reason" rows="3" maxlength="500" placeholder="Why is this request cancelled? (at least ${MIN_REASON} characters)"></textarea></label>
        <div class="rq-dialog-foot"><button class="rq-btn" value="close">Keep request</button><button class="rq-btn pri" value="ok" data-confirm disabled>Cancel request</button></div>
      </form>
    </dialog>`;

  const state = { tab: 'NEW', rows: { NEW: [], SCHEDULED: [], IN_PROGRESS: [] }, totals: {}, srfs: [], selected: new Set(), active: null };
  const list = $('[data-list]', el);
  const dialog = $('.rq-dialog', el);
  const reason = $('textarea', dialog);
  let cancelling = [];

  /* ---------- Drawing ---------- */
  const chip = (r) => r.stuck ? '<span class="rq-chip stuck">Delayed</span>' : r.priority === 'URGENT' ? '<span class="rq-chip urgent">Urgent</span>'
    : '<span class="rq-chip">Normal</span>';
  const glyph = { NEW: 'plus', SCHEDULED: 'clock', IN_PROGRESS: 'spark' };
  const detail = (r) => [r.requestNo, r.clientCity, plural(r.machines, 'machine'),
    r.status === 'SCHEDULED' && r.engineer, r.status === 'IN_PROGRESS' && `${r.machinesDone}/${r.machines} done`].filter(Boolean).join(' · ');
  const side = (r) => r.status === 'NEW' ? `<b>${esc(String(r.daysOpen))}d</b><small>waiting</small>`
    : `<b>${r.visitDate ? esc(dayLabel(r.visitDate)) : '–'}</b><small>visit</small>`;

  function rowHtml(r) {
    const pending = r.status === 'NEW';
    return `<li class="rq-row${state.selected.has(r.id) ? ' sel' : ''}" data-id="${r.id}">
      ${edit && pending ? `<label class="rq-check"><input type="checkbox" data-pick="${r.id}" ${state.selected.has(r.id) ? 'checked' : ''} aria-label="Select ${esc(r.requestNo)}"><i></i></label>` : ''}
      <span class="rq-ic" aria-hidden="true">${icon(glyph[r.status])}</span>
      <a class="rq-main" href="#service/${encodeURIComponent(r.id)}" data-row="${r.id}">
        <span class="rq-title"><b>${esc(r.clientName)}</b>${chip(r)}</span>
        <small>${esc(detail(r))}</small>
      </a>
      <span class="rq-side">${side(r)}</span>
      <span class="rq-acts">${pending && edit ? `
        <button type="button" class="rq-act" data-cancel="${r.id}" aria-label="Cancel ${esc(r.requestNo)}" title="Cancel request">${icon('close')}</button>
        <a class="rq-act ok" href="#scheduler/new?request=${encodeURIComponent(r.id)}" aria-label="Book a visit for ${esc(r.requestNo)}" title="Book visit">${icon('check')}</a>`
        : `<a class="rq-act" href="#service/${encodeURIComponent(r.id)}" aria-label="Open ${esc(r.requestNo)}" title="Open request">${icon('arrow')}</a>`}</span>
    </li>`;
  }

  // A signed copy that has come in by mail and waits to be verified is new work too.
  const srfHtml = (s) => `<li class="rq-row">
      ${edit ? '<span class="rq-check" aria-hidden="true"></span>' : ''}
      <span class="rq-ic" aria-hidden="true">${icon('file')}</span>
      <a class="rq-main" href="#srf/${Number(s.id)}">
        <span class="rq-title"><b class="srf-no">${esc(s.srfNo)}</b><b>${esc(s.requesterName)}</b><span class="rq-chip urgent">Reply received</span></span>
        <small>${esc(s.siteName)}</small>
      </a>
      <span class="rq-side"></span>
      <span class="rq-acts"><a class="rq-act" href="#srf/${Number(s.id)}" aria-label="Open ${esc(s.srfNo)}" title="Open SRF">${icon('arrow')}</a></span>
    </li>`;

  function drawList(enter = true) {
    const rows = state.rows[state.tab];
    const srfs = state.tab === 'NEW' ? state.srfs : [];
    list.innerHTML = rows.length || srfs.length ? `<ul>${srfs.map(srfHtml).join('')}${rows.map(rowHtml).join('')}</ul><i class="rq-glow" aria-hidden="true"></i>`
      : `<div class="rq-empty">${icon('check')}<b>${state.tab === 'NEW' ? 'Queue is clear' : 'Nothing here'}</b><small>${state.tab === 'NEW' ? 'New service requests will show up here.' : 'No requests in this state right now.'}</small></div>`;
    if (enter && !calm()) $$('.rq-row', list).forEach((row, i) => row.animate(
      [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 260, delay: i * 35, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
    moveGlow();
    drawChrome();
  }

  function drawChrome() {
    TABS.forEach(([key]) => {
      const tab = $(`[data-tab="${key}"]`, el);
      tab.setAttribute('aria-selected', String(key === state.tab));
      tick($(`[data-count="${key}"]`, el), (state.totals[key] ?? 0) + (key === 'NEW' ? state.srfs.length : 0));
    });
    const ink = $('.rq-ink', el);
    const on = $(`[data-tab="${state.tab}"]`, el);
    ink.style.width = `${on.offsetWidth}px`;
    ink.style.transform = `translateX(${on.offsetLeft}px)`;
    const visible = state.rows[state.tab].filter((r) => state.selected.has(r.id));
    const all = $('[data-all]', el);
    if (all) {
      const pending = state.tab === 'NEW' && state.rows.NEW.length > 0;
      all.closest('label').hidden = !pending;
      all.checked = pending && visible.length === state.rows.NEW.length;
      all.indeterminate = visible.length > 0 && !all.checked;
    }
    el.classList.toggle('bulk', state.tab === 'NEW' && visible.length > 0);
    $('[data-selected]', el).textContent = `${visible.length} selected`;
  }

  /** Counts roll to their new value. */
  function tick(node, value) {
    if (node.textContent === String(value)) return;
    const up = value > Number(node.textContent);
    node.textContent = String(value);
    if (!calm()) node.animate([{ transform: `translateY(${up ? 8 : -8}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'ease-out' });
  }

  /** A soft highlight glides to the active row. */
  function moveGlow() {
    const glow = $('.rq-glow', list);
    const row = state.active && $(`.rq-row[data-id="${state.active}"]`, list);
    if (!glow) return;
    glow.classList.toggle('on', Boolean(row));
    if (row) {
      glow.style.height = `${row.offsetHeight}px`;
      glow.style.transform = `translateY(${row.offsetTop}px)`;
    }
  }

  /* ---------- Data ---------- */
  const replies = () => get('/api/srf' + query({ status: 'RECEIVED' })).then((r) => r.items);

  /** A reply that comes in while the dashboard is open is announced and listed under New, without a reload. */
  async function watchReplies() {
    if (document.hidden || Date.now() - touched > AWAY_MS) return;
    // Someone without the Service Request module, or a lost connection, is simply left as it is.
    const now = await replies().catch(() => null);
    if (!now || !el.isConnected) return;
    const fresh = now.filter((s) => !state.srfs.some((old) => old.id === s.id));
    if (!fresh.length && now.length === state.srfs.length) return;
    state.srfs = now;
    drawList(false);
    fresh.forEach((s) => toast(`Reply received for ${s.srfNo} · ${s.requesterName}`));
    if (!calm()) fresh.forEach((s) => $(`.rq-row a[href="#srf/${Number(s.id)}"]`, list)?.closest('.rq-row').animate(
      [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.2,.8,.2,1)' }));
  }

  let watcher = null;
  /** Runs while the queue is on screen; leaving the dashboard ends it. */
  function watch() {
    if (watcher) return;
    // Coming back to the tab looks at once, without waiting for the next turn.
    const back = () => { if (el.isConnected && !document.hidden) { touched = Date.now(); watchReplies(); } };
    document.addEventListener('visibilitychange', back);
    watcher = setInterval(() => {
      if (el.isConnected) watchReplies();
      else { clearInterval(watcher); watcher = null; document.removeEventListener('visibilitychange', back); }
    }, WATCH_MS);
  }

  async function load() {
    list.innerHTML = '<div class="rq-loading"><i></i><i></i><i></i></div>';
    try {
      const replied = replies().catch(() => []);
      const queue = await get('/api/requests/queue');
      state.srfs = await replied;
      TABS.forEach(([key]) => { state.rows[key] = queue[key].items; state.totals[key] = queue[key].total ?? queue[key].items.length; });
      drawList();
    } catch (error) {
      list.innerHTML = `<div class="rq-empty">${icon('alert')}<b>Could not load requests</b><small>${esc(error.message)}</small><button type="button" class="rq-btn" data-reload>Try again</button></div>`;
    }
  }

  /* ---------- Cancel with undo ---------- */
  function askCancel(ids) {
    if (!ids.length) return;
    cancelling = ids;
    reason.value = '';
    $$('[data-reason]', dialog).forEach((b) => b.setAttribute('aria-pressed', 'false'));
    $('[data-confirm]', dialog).disabled = true;
    $('#rq-dialog-title', dialog).textContent = ids.length > 1 ? `Cancel ${ids.length} requests` : 'Cancel request';
    dialog.showModal();
    reason.focus();
  }

  async function swipeOut(ids) {
    const rows = ids.map((id) => $(`.rq-row[data-id="${id}"]`, list)).filter(Boolean);
    if (calm()) return;
    await Promise.all(rows.map((row) => row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-96px)' }],
      { duration: 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished));
    await Promise.all(rows.map((row) => row.animate([{ height: `${row.offsetHeight}px` }, { height: '0px', paddingBlock: '0px', marginBlock: '0px' }],
      { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished));
  }

  async function cancel(ids, why) {
    const taken = state.rows.NEW.filter((r) => ids.includes(r.id));
    const nextActive = state.rows.NEW.find((r) => !ids.includes(r.id) && state.rows.NEW.indexOf(r) > state.rows.NEW.findIndex((x) => x.id === ids[0]));
    await swipeOut(ids);
    state.rows.NEW = state.rows.NEW.filter((r) => !ids.includes(r.id));
    state.totals.NEW -= taken.length;
    ids.forEach((id) => state.selected.delete(id));
    state.active = nextActive?.id ?? state.rows.NEW[0]?.id ?? null;
    drawList(false);
    const label = taken.length === 1 ? taken[0].requestNo : `${taken.length} requests`;
    undoToast(`Cancelled ${label}`, async ({ keepalive }) => {
      try {
        for (const r of taken) {
          const res = await api(`/api/requests/${encodeURIComponent(r.id)}/cancel`, { method: 'POST', body: { reason: why }, keepalive });
          if (!res.ok) throw new Error((res.data && res.data.error) || `Could not cancel ${r.requestNo}`);
        }
      } finally {
        if (el.isConnected) load(); // show what the server now holds, including any request that failed to cancel
      }
    }, () => {
      state.rows.NEW = [...state.rows.NEW, ...taken].sort((a, b) => Number(b.stuck) - Number(a.stuck) || a.requestDate.localeCompare(b.requestDate));
      state.totals.NEW += taken.length;
      if (el.isConnected && state.tab === 'NEW') {
        drawList(false);
        if (!calm()) taken.forEach((r) => $(`.rq-row[data-id="${r.id}"]`, list)?.animate(
          [{ opacity: 0, transform: 'translateX(-96px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' }));
      }
    });
  }

  /* ---------- Events ---------- */
  el.addEventListener('click', (event) => {
    const t = event.target;
    const tab = t.closest('[data-tab]');
    if (tab && tab.dataset.tab !== state.tab) { state.tab = tab.dataset.tab; state.active = null; drawList(); return; }
    if (t.closest('[data-reload]')) { load(); return; }
    const one = t.closest('[data-cancel]');
    if (one) { askCancel([Number(one.dataset.cancel)]); return; }
    if (t.closest('[data-bulk-cancel]')) { askCancel(state.rows.NEW.filter((r) => state.selected.has(r.id)).map((r) => r.id)); return; }
    const pick = t.closest('[data-reason]');
    if (pick) {
      reason.value = pick.dataset.reason;
      $$('[data-reason]', dialog).forEach((b) => b.setAttribute('aria-pressed', String(b === pick)));
      $('[data-confirm]', dialog).disabled = false;
    }
  });
  el.addEventListener('change', (event) => {
    const box = event.target;
    if (box.matches('[data-pick]')) {
      const id = Number(box.dataset.pick);
      if (box.checked) state.selected.add(id); else state.selected.delete(id);
      box.closest('.rq-row').classList.toggle('sel', box.checked);
      drawChrome();
    } else if (box.matches('[data-all]')) {
      state.rows.NEW.forEach((r) => (box.checked ? state.selected.add(r.id) : state.selected.delete(r.id)));
      drawList(false);
    }
  });
  el.addEventListener('focusin', (event) => {
    const row = event.target.closest('.rq-row');
    if (row) { state.active = Number(row.dataset.id); moveGlow(); }
  });
  list.addEventListener('pointerover', (event) => {
    const row = event.target.closest('.rq-row');
    if (row && Number(row.dataset.id) !== state.active) { state.active = Number(row.dataset.id); moveGlow(); }
  });
  const enough = () => reason.value.trim().length >= MIN_REASON;
  reason.addEventListener('input', () => { $('[data-confirm]', dialog).disabled = !enough(); });
  reason.addEventListener('keydown', (event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && enough()) dialog.close('ok'); });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'ok' && enough()) cancel(cancelling, reason.value.trim());
    dialog.returnValue = '';
  });

  el.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input[type=text], textarea, select, dialog')) return;
    const rows = state.rows[state.tab];
    const at = rows.findIndex((r) => r.id === state.active);
    const key = event.key.toLowerCase();
    if (key === 'j' || key === 'k') {
      event.preventDefault();
      if (!rows.length) return;
      const next = rows[at === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)))];
      $(`[data-row="${next.id}"]`, list)?.focus();
      return;
    }
    if (!edit || state.tab !== 'NEW' || at === -1) return;
    const targets = rows.filter((r) => state.selected.has(r.id)).map((r) => r.id);
    if (key === 'x') {
      event.preventDefault();
      $(`[data-pick="${state.active}"]`, list)?.click();
    } else if (key === 'c') {
      event.preventDefault();
      askCancel(targets.length ? targets : [state.active]);
    } else if (key === 'b') {
      event.preventDefault();
      location.hash = `#scheduler/new?request=${encodeURIComponent(state.active)}`;
    }
  });

  load();
  return { el, refresh: () => { drawChrome(); watch(); } };
}
