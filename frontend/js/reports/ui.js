// Small UI helpers shared by every page.

import { indianDay } from '../dmy.js';
export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));


/** 2026-11-04 → 04 Nov 2026 */
export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(indianDay(iso) + 'T00:00:00');
  return isNaN(d) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const badge = (tone, text) => `<span class="badge b-${tone}">${esc(text)}</span>`;

const RESULT_TONES = { PASS: 'ok', FAIL: 'bad', INCOMPLETE: 'warn', PENDING: 'warn', NA: 'mut' };
const RESULT_TEXT = { PASS: 'Pass', FAIL: 'Fail', INCOMPLETE: 'Incomplete', PENDING: 'Pending', NA: 'N/A' };
export const resultBadge = (r) => badge(RESULT_TONES[r] || 'mut', RESULT_TEXT[r] || r || '—');

const STATUS = { DRAFT: ['mut', 'Draft'], SUBMITTED: ['info', 'Awaiting review'], RETURNED: ['warn', 'Returned'], ISSUED: ['ok', 'Issued'], SUPERSEDED: ['mut', 'Superseded'], WITHDRAWN: ['mut', 'Withdrawn'] };
export const statusBadge = (s) => badge(...(STATUS[s] || ['mut', s]));

/** The module's own overlay, dialog and toast, added to the page the first time they are needed. */
function layer() {
  let box = document.getElementById('qaLayer');
  if (!box) {
    box = document.createElement('div');
    box.id = 'qaLayer';
    box.className = 'qa-mod';
    box.innerHTML = '<div class="ov" id="qaOverlay"></div><div class="dlg" id="qaDialog" role="dialog" aria-modal="true"></div><div class="toast" id="qaToast" role="status"></div>';
    document.body.append(box);
  }
  return box;
}

export function toast(message, ok = true) {
  const t = $('#qaToast', layer());
  t.textContent = message;
  t.classList.toggle('bad', !ok);
  t.classList.add('on');
  clearTimeout(t.timer);
  t.timer = setTimeout(() => t.classList.remove('on'), 3200);
}

function openDialog(html) {
  const box = layer();
  const d = $('#qaDialog', box);
  d.innerHTML = html;
  d.classList.add('on');
  $('#qaOverlay', box).classList.add('on');
  return d;
}

export function closeDialog() {
  const box = document.getElementById('qaLayer');
  if (!box) return;
  $('#qaDialog', box).classList.remove('on');
  $('#qaOverlay', box).classList.remove('on');
}

/** Resolves true when confirmed. */
export function confirmDialog(title, text, okLabel, danger = false) {
  return new Promise((resolve) => {
    const d = openDialog(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="f"><button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'pri'}" data-yes>${esc(okLabel)}</button></div>`);
    d.querySelector('[data-no]').onclick = () => { closeDialog(); resolve(false); };
    d.querySelector('[data-yes]').onclick = () => { closeDialog(); resolve(true); };
  });
}

/** A list to pick one item from; resolves with the chosen item, or null when cancelled. */
export function pickDialog(title, items, label, empty) {
  return new Promise((resolve) => {
    const list = items.length
      ? `<div class="pick-list">${items.map((x, i) => `<button type="button" class="btn pick-item" data-pick="${i}">${label(x)}</button>`).join('')}</div>`
      : `<p>${esc(empty)}</p>`;
    const d = openDialog(`<h3>${esc(title)}</h3>${list}<div class="f"><button class="btn" data-no>Cancel</button></div>`);
    d.querySelector('[data-no]').onclick = () => { closeDialog(); resolve(null); };
    d.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => { closeDialog(); resolve(items[+b.dataset.pick]); }; });
  });
}

/** Resolves with the entered text, or null when cancelled. */
export function promptDialog(title, label) {
  return new Promise((resolve) => {
    const d = openDialog(`<h3>${esc(title)}</h3><div class="form"><div><label for="promptText">${esc(label)}</label><textarea id="promptText" rows="3" maxlength="1000"></textarea></div></div><div class="f"><button class="btn" data-no>Cancel</button><button class="btn pri" data-yes>Continue</button></div>`);
    const input = d.querySelector('#promptText');
    input.focus();
    d.querySelector('[data-no]').onclick = () => { closeDialog(); resolve(null); };
    d.querySelector('[data-yes]').onclick = () => {
      if (!input.value.trim()) { input.focus(); return; }
      closeDialog();
      resolve(input.value.trim());
    };
  });
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDialog(); });

export function debounce(fn, ms) {
  let timer;
  const run = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  run.flush = (...args) => { clearTimeout(timer); return fn(...args); };
  run.cancel = () => clearTimeout(timer);
  return run;
}
