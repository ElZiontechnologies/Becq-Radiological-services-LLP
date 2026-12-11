/* Type to find, in any long dropdown. With a <select> of MIN options or more focused, typing a letter opens a small
   search box under it: what is typed so far narrows the list to the options that match (every word, anywhere in the
   option's text, those that start with it first). Enter or a click picks one; Esc or a click elsewhere leaves it.

   The <select> itself is never replaced or restyled: the pick is written to it (select.value, then 'input' and
   'change', as if chosen by hand), so forms, filters and saved values work exactly as before. A short select, a
   multiple one, a disabled one, or one marked data-no-search keeps the browser's own behaviour. */
import '../css/select-search.css';
import { matchOptions } from './option-match.js';

/** Dropdowns shorter than this keep the browser's own behaviour. */
export const MIN = 8;

const searchable = (el) => el instanceof HTMLSelectElement && !el.multiple && !el.disabled && el.size <= 1 &&
  !el.hasAttribute('data-no-search') && !el.closest('[data-no-search]') && !el.hidden && el.options.length >= MIN;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let open = null; // { select, box, input, list, shown, active, cleanup }

function close(refocus) {
  if (!open) return;
  const { select, box, cleanup } = open;
  open = null;
  cleanup();
  box.remove();
  if (refocus && select.isConnected) select.focus({ preventScroll: true });
}

function choose(o) {
  const { select } = open;
  const changed = select.selectedIndex !== o.index;
  close(true);
  if (!changed || !select.isConnected || select.disabled) return;
  select.selectedIndex = o.index;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function draw() {
  const { select, input, list } = open;
  const options = [...select.options].filter((o) => !o.disabled && !o.hidden).map((o) => ({ index: o.index, text: o.textContent.trim() }));
  open.shown = matchOptions(options, input.value);
  const at = open.shown.findIndex((o) => o.index === select.selectedIndex);
  open.active = input.value.trim() ? 0 : Math.max(0, at);
  list.innerHTML = open.shown.length
    ? open.shown.map((o, i) => `<li role="option" id="ss-o${i}" data-i="${i}" aria-selected="${o.index === select.selectedIndex}">${esc(o.text || '—')}</li>`).join('')
    : '<li class="ss-none" aria-disabled="true">No match</li>';
  mark(open.active);
}

function mark(i) {
  const { list, input, shown } = open;
  if (!shown.length) { input.removeAttribute('aria-activedescendant'); return; }
  open.active = Math.max(0, Math.min(shown.length - 1, i));
  list.querySelectorAll('li[data-i]').forEach((li) => li.classList.toggle('on', Number(li.dataset.i) === open.active));
  input.setAttribute('aria-activedescendant', `ss-o${open.active}`);
  list.querySelector(`li[data-i="${open.active}"]`)?.scrollIntoView({ block: 'nearest' });
}

/** Under the select (above it when there is no room), inside an open <dialog> if the select is in one. */
function place() {
  const { select, box } = open;
  const r = select.getBoundingClientRect();
  if (!r.width && !r.height) { close(false); return; }
  const width = Math.min(Math.max(r.width, 240), innerWidth - 16);
  const left = Math.min(Math.max(8, r.left), innerWidth - width - 8);
  box.style.setProperty('width', `${width}px`);
  box.style.setProperty('left', `${left}px`);
  box.style.setProperty('top', `${r.bottom + 6}px`);
  const h = box.offsetHeight;
  const top = r.bottom + 6 + h > innerHeight - 8 && r.top - 6 - h > 8 ? r.top - 6 - h : r.bottom + 6;
  box.style.setProperty('top', `${top}px`);
  // A transformed ancestor (a dialog mid-animation) moves fixed boxes; correct by what actually landed.
  const got = box.getBoundingClientRect();
  if (Math.abs(got.left - left) > 1 || Math.abs(got.top - top) > 1) {
    box.style.setProperty('left', `${left * 2 - got.left}px`);
    box.style.setProperty('top', `${top * 2 - got.top}px`);
  }
}

function start(select, typed) {
  close(false);
  const box = document.createElement('div');
  box.className = 'ss-pop';
  const name = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.replace(/\*/g, '').trim() || 'options';
  box.innerHTML = `<input class="ss-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="ss-list"
      autocomplete="off" spellcheck="false" placeholder="Type to search" aria-label="Search ${esc(name)}">
    <ul class="ss-list" id="ss-list" role="listbox" aria-label="${esc(name)}"></ul>`;
  (select.closest('dialog[open]') || document.body).append(box);
  const input = box.querySelector('input');
  const list = box.querySelector('ul');
  input.value = typed;

  const outside = (e) => { if (!box.contains(e.target)) close(false); };
  const scrolled = (e) => { if (!box.contains(e.target)) place(); };
  const gone = () => close(false);
  const watch = new MutationObserver(() => { if (!select.isConnected || select.disabled) close(false); else draw(); });
  watch.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  addEventListener('pointerdown', outside, true);
  addEventListener('scroll', scrolled, true);
  addEventListener('resize', gone);
  addEventListener('hashchange', gone);
  open = { select, box, input, list, shown: [], active: 0, cleanup: () => {
    watch.disconnect();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('scroll', scrolled, true);
    removeEventListener('resize', gone);
    removeEventListener('hashchange', gone);
  } };

  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => {
    if (!open) return;
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); mark(open.active + step); return; }
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation();
      const o = open.shown[open.active];
      if (o) choose(o);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { e.preventDefault(); close(true); }
  });
  list.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the typing box focused
  list.addEventListener('pointermove', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && Number(li.dataset.i) !== open?.active) mark(Number(li.dataset.i));
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && open) choose(open.shown[Number(li.dataset.i)]);
  });

  draw();
  place();
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}

/** Wire once: every long dropdown on the page, now and later, can be searched by typing. */
export function selectSearch() {
  addEventListener('keydown', (e) => {
    const select = e.target;
    if (!searchable(select) || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key.length !== 1 || e.key === ' ') return; // a letter, digit or sign: arrows, Space and Enter stay the browser's
    e.preventDefault();
    start(select, e.key);
  }, true);
}
