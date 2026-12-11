/* A text field with suggestions, in the app's own style. An <input data-list="ID"> takes its suggestions from the
   <datalist id="ID"> (each option's value, and its label as a quiet second line). Focus or a click opens them under the
   field, typing narrows them (every word, anywhere, those that start with it first), the arrow keys move a green ink
   from row to row, and Enter or a click puts the value in the field.

   The field stays a plain text field: anything can still be typed, and a choice is written to it as the browser's own
   list would (value, then 'input' with inputType "insertReplacementText", then 'change'), so the page's handlers see a
   pick exactly as before. The browser's own list is never used (no list attribute), so it cannot show its dark box. */
import '../css/combo.css';
import { matchOptions } from './option-match.js';

/** Rows drawn at once; typing narrows the rest. */
const SHOWN = 120;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let open = null; // { input, box, list, ink, shown, active, cleanup }

const optionsOf = (input) => {
  const source = document.getElementById(input.dataset.list);
  if (!source) return [];
  return [...source.options].map((o, index) => ({ index, value: o.value, label: o.label && o.label !== o.value ? o.label : '', text: `${o.value} ${o.label || ''}` }));
};

function close() {
  if (!open) return;
  const { box, input, cleanup } = open;
  open = null;
  cleanup();
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  box.classList.add('out');
  const gone = () => box.remove();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) gone();
  else { box.addEventListener('animationend', gone, { once: true }); setTimeout(gone, 300); }
}

function choose(o) {
  const { input } = open;
  close();
  if (!input.isConnected || input.readOnly || input.disabled) return;
  input.value = o.value;
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: o.value }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function draw(query) {
  const { input, list } = open;
  const all = optionsOf(input);
  const found = matchOptions(all, query);
  open.shown = found.slice(0, SHOWN);
  const current = all.findIndex((o) => o.value === input.value);
  list.innerHTML = open.shown.length
    ? open.shown.map((o, i) => `<li role="option" id="cb-o${i}" data-i="${i}" style="--d:${Math.min(i, 10)}" aria-selected="${o.index === current}">
        <b>${esc(o.value)}</b>${o.label ? `<small>${esc(o.label)}</small>` : ''}</li>`).join('') +
      (found.length > SHOWN ? `<li class="cb-more" aria-disabled="true">${found.length - SHOWN} more: type to narrow</li>` : '')
    : `<li class="cb-none" aria-disabled="true">${all.length ? 'No match. What you typed is kept.' : 'Nothing on the register yet'}</li>`;
  open.box.querySelector('.cb-count').textContent = all.length ? `${found.length} of ${all.length}` : '';
  const at = open.shown.findIndex((o) => o.index === current);
  mark(query.trim() ? 0 : Math.max(0, at), true);
}

function mark(i, quiet) {
  const { list, input, ink, shown } = open;
  if (!shown.length) { ink.hidden = true; input.removeAttribute('aria-activedescendant'); return; }
  open.active = Math.max(0, Math.min(shown.length - 1, i));
  const li = list.querySelector(`li[data-i="${open.active}"]`);
  list.querySelectorAll('li.on').forEach((x) => x.classList.remove('on'));
  li.classList.add('on');
  input.setAttribute('aria-activedescendant', li.id);
  // The ink slides to the row (it lives in the list, so it scrolls with it).
  ink.hidden = false;
  ink.style.setProperty('--y', `${li.offsetTop}px`);
  ink.style.setProperty('--h', `${li.offsetHeight}px`);
  if (!quiet) li.scrollIntoView({ block: 'nearest' });
}

/** Under the field (above it when there is no room below). */
function place() {
  const { input, box } = open;
  const r = input.getBoundingClientRect();
  if (!r.width && !r.height) { close(); return; }
  const width = Math.min(Math.max(r.width, 260), innerWidth - 16);
  const left = Math.min(Math.max(8, r.left), innerWidth - width - 8);
  box.style.setProperty('width', `${width}px`);
  box.style.setProperty('left', `${left}px`);
  const h = box.offsetHeight;
  const below = r.bottom + 6 + h <= innerHeight - 8 || r.top - 6 - h < 8;
  box.classList.toggle('up', !below);
  box.style.setProperty('top', `${below ? r.bottom + 6 : r.top - 6 - h}px`);
}

function start(input) {
  if (open?.input === input) return;
  close();
  const box = document.createElement('div');
  box.className = 'cb-pop';
  box.innerHTML = `<div class="cb-head"><span class="cb-dot" aria-hidden="true"></span><span>From the register</span><span class="cb-count"></span></div>
    <ul class="cb-list" id="cb-list" role="listbox"><i class="cb-ink" aria-hidden="true" hidden></i></ul>`;
  (input.closest('dialog[open]') || document.body).append(box);
  const list = box.querySelector('ul');
  const ink = list.querySelector('.cb-ink');
  list.innerHTML = '';
  const outside = (e) => { if (!box.contains(e.target) && e.target !== input) close(); };
  const moved = (e) => { if (!box.contains(e.target)) place(); };
  addEventListener('pointerdown', outside, true);
  addEventListener('scroll', moved, true);
  addEventListener('resize', close);
  addEventListener('hashchange', close);
  open = { input, box, list, ink, shown: [], active: 0, cleanup: () => {
    removeEventListener('pointerdown', outside, true);
    removeEventListener('scroll', moved, true);
    removeEventListener('resize', close);
    removeEventListener('hashchange', close);
  } };
  // draw() rewrites the rows; the ink is put back each time.
  const redraw = (q) => { draw(q); list.prepend(ink); mark(open.active, true); };
  open.redraw = redraw;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', 'cb-list');
  input.setAttribute('aria-expanded', 'true');
  list.addEventListener('pointerdown', (e) => e.preventDefault()); // the field keeps the focus
  list.addEventListener('pointermove', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && open && Number(li.dataset.i) !== open.active) mark(Number(li.dataset.i), true);
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && open) choose(open.shown[Number(li.dataset.i)]);
  });
  redraw('');
  place();
}

const usable = (el) => el instanceof HTMLInputElement && el.dataset.list && !el.readOnly && !el.disabled;

/** Wire once: every <input data-list> on any page, now and later. */
export function comboLists() {
  addEventListener('focusin', (e) => { if (usable(e.target)) start(e.target); });
  addEventListener('pointerdown', (e) => { if (usable(e.target) && !open) start(e.target); });
  addEventListener('focusout', (e) => { if (open && e.target === open.input) setTimeout(() => { if (open && document.activeElement !== open.input) close(); }, 0); });
  addEventListener('input', (e) => {
    if (!usable(e.target) || e.inputType === 'insertReplacementText') return;
    if (!open || open.input !== e.target) start(e.target);
    open.redraw(e.target.value);
    place();
  });
  addEventListener('keydown', (e) => {
    if (!usable(e.target)) return;
    if (!open || open.input !== e.target) {
      if (e.key === 'ArrowDown' || (e.key === 'ArrowUp' && e.altKey)) { e.preventDefault(); start(e.target); }
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); mark(open.active + step); return; }
    if (e.key === 'Enter' && open.shown.length) {
      e.preventDefault(); e.stopPropagation();
      choose(open.shown[open.active]);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') close();
  }, true);
}
