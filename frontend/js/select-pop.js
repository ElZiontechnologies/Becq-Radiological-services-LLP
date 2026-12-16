/* Every dropdown in the app opens the same way: the browser's own list never shows. A click, Space, Enter, Alt+Down or
   F4 on any single <select> opens a card under it in the project's style (the one js/combo.js uses for text fields):
   it unfolds from the field, its rows rise in one after another, a green ink slides to the row the arrow keys or the
   pointer are on, and the chosen row carries a tick. A long list (MIN options or more) has a search box at the top, and
   typing a letter on the closed select opens it with that letter already typed.

   The <select> stays in the page as the source of truth: a pick is written to it (selectedIndex, then 'input' and
   'change', as if chosen by hand), so forms, filters and saved values work exactly as before. A multiple select, a list
   box (size > 1), a disabled one, or one marked data-native (or inside [data-native]) keeps the browser's own list. */
import '../css/combo.css';
import { matchOptions } from './option-match.js';

/** Lists this long or longer get a search box. */
export const MIN = 8;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ours = (el) => el instanceof HTMLSelectElement && !el.multiple && el.size <= 1 && !el.disabled &&
  !el.matches('[data-native]') && !el.closest('[data-native]');

let open = null; // { select, anchor, box, list, ink, input, shown, active, cleanup, redraw }

function close(refocus) {
  if (!open) return;
  const { select, anchor, box, cleanup } = open;
  open = null;
  cleanup();
  select.classList.remove('sp-on');
  anchor.classList.remove('sp-on');
  anchor.setAttribute('aria-expanded', 'false');
  anchor.removeAttribute('aria-activedescendant');
  box.classList.add('out');
  const gone = () => box.remove();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) gone();
  else { box.addEventListener('animationend', gone, { once: true }); setTimeout(gone, 300); }
  if (refocus && anchor.isConnected) anchor.focus({ preventScroll: true });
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

const optionsOf = (select) => [...select.options].filter((o) => !o.hidden && !o.disabled)
  .map((o) => ({ index: o.index, text: o.textContent.trim(), group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : '' }));

function draw() {
  const { select, list, input } = open;
  const all = optionsOf(select);
  const query = input ? input.value : '';
  open.shown = matchOptions(all, query);
  let group = null;
  list.innerHTML = open.shown.length
    ? open.shown.map((o, i) => {
      const head = !query.trim() && o.group !== group ? ((group = o.group) ? `<li class="cb-group" aria-hidden="true">${esc(group)}</li>` : '') : '';
      return `${head}<li role="option" id="sp-o${i}" data-i="${i}" style="--d:${Math.min(i, 10)}" aria-selected="${o.index === select.selectedIndex}"><b>${esc(o.text || '—')}</b></li>`;
    }).join('')
    : `<li class="cb-none" aria-disabled="true">${all.length ? 'No match' : 'Nothing to choose yet'}</li>`;
  list.prepend(open.ink);
  const count = open.box.querySelector('.cb-count');
  if (count) count.textContent = all.length > 1 ? (query.trim() ? `${open.shown.length} of ${all.length}` : `${all.length}`) : '';
  const at = open.shown.findIndex((o) => o.index === select.selectedIndex);
  mark(query.trim() ? 0 : Math.max(0, at), false);
}

function mark(i, quiet = true) {
  const { list, anchor, input, ink, shown } = open;
  const owner = input || anchor;
  if (!shown.length) { ink.hidden = true; owner.removeAttribute('aria-activedescendant'); return; }
  open.active = Math.max(0, Math.min(shown.length - 1, i));
  const li = list.querySelector(`li[data-i="${open.active}"]`);
  list.querySelectorAll('li.on').forEach((x) => x.classList.remove('on'));
  li.classList.add('on');
  owner.setAttribute('aria-activedescendant', li.id);
  ink.hidden = false;
  ink.style.setProperty('--y', `${li.offsetTop}px`);
  ink.style.setProperty('--h', `${li.offsetHeight}px`);
  if (!quiet) li.scrollIntoView({ block: 'nearest' });
}

/** Under the field (above it when there is no room below), corrected for a transformed ancestor such as a dialog
    mid-animation. */
function place() {
  const { anchor, box } = open;
  const r = anchor.getBoundingClientRect();
  if (!r.width && !r.height) { close(false); return; }
  const width = Math.min(Math.max(r.width, 200), innerWidth - 16);
  const left = Math.min(Math.max(8, r.left), innerWidth - width - 8);
  box.style.setProperty('width', `${width}px`);
  box.style.setProperty('left', `${left}px`);
  box.style.setProperty('top', `${r.bottom + 6}px`);
  const h = box.offsetHeight;
  const below = r.bottom + 6 + h <= innerHeight - 8 || r.top - 6 - h < 8;
  const top = below ? r.bottom + 6 : r.top - 6 - h;
  box.classList.toggle('up', !below);
  box.style.setProperty('top', `${top}px`);
  const got = box.getBoundingClientRect();
  if (Math.abs(got.left - left) > 1 || Math.abs(got.top - top) > 1) {
    box.style.setProperty('left', `${left * 2 - got.left}px`);
    box.style.setProperty('top', `${top * 2 - got.top}px`);
  }
}

const nameOf = (select) => select.getAttribute('aria-label') ||
  select.labels?.[0]?.textContent.replace(/\*/g, '').trim() || select.options[0]?.textContent.trim() || 'Choose';

/** Open the card for a select. `anchor` is what it hangs from and what keeps the focus (the select itself, or a styled
    button standing in for a hidden select). `typed` starts the search. */
export function openSelect(select, anchor = select, typed = '') {
  if (open?.select === select) { close(true); return; }
  close(false);
  const searching = select.options.length >= MIN;
  const box = document.createElement('div');
  box.className = 'cb-pop sp-pop';
  box.innerHTML = (searching
    ? `<div class="sp-search"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="sp-list" autocomplete="off"
          spellcheck="false" placeholder="Type to search" aria-label="Search ${esc(nameOf(select))}"><span class="cb-count"></span></div>`
    : '') +
    `<ul class="cb-list" id="sp-list" role="listbox" aria-label="${esc(nameOf(select))}"></ul>`;
  (anchor.closest('dialog[open]') || document.body).append(box);
  const list = box.querySelector('ul');
  const input = box.querySelector('input');
  const ink = document.createElement('i');
  ink.className = 'cb-ink';
  ink.setAttribute('aria-hidden', 'true');
  ink.hidden = true;
  if (input) input.value = typed;

  const outside = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(false); };
  const moved = (e) => { if (!box.contains(e.target)) place(); };
  const gone = () => close(false);
  const watch = new MutationObserver(() => { if (!select.isConnected || select.disabled) close(false); else draw(); });
  watch.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  addEventListener('pointerdown', outside, true);
  addEventListener('scroll', moved, true);
  addEventListener('resize', gone);
  addEventListener('hashchange', gone);
  open = { select, anchor, box, list, ink, input, shown: [], active: 0, cleanup: () => {
    watch.disconnect();
    removeEventListener('pointerdown', outside, true);
    removeEventListener('scroll', moved, true);
    removeEventListener('resize', gone);
    removeEventListener('hashchange', gone);
  } };
  select.classList.add('sp-on');
  anchor.classList.add('sp-on');
  anchor.setAttribute('aria-expanded', 'true');
  anchor.setAttribute('aria-controls', 'sp-list');

  list.addEventListener('pointerdown', (e) => e.preventDefault()); // the focus stays where it is
  list.addEventListener('pointermove', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && open && Number(li.dataset.i) !== open.active) mark(Number(li.dataset.i));
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li && open) choose(open.shown[Number(li.dataset.i)]);
  });
  input?.addEventListener('input', () => { draw(); place(); });

  draw();
  place();
  if (input) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); }
}

/** Keys while the card is open: on its search box, or on the select / button it hangs from. */
function onOpenKey(e) {
  const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
  if (step && !e.altKey) { e.preventDefault(); e.stopPropagation(); mark(open.active + step, false); return true; }
  if (!open.input && (e.key === 'Home' || e.key === 'End')) { e.preventDefault(); mark(e.key === 'Home' ? 0 : open.shown.length - 1, false); return true; }
  if (e.key === 'Enter' || (!open.input && e.key === ' ')) {
    e.preventDefault(); e.stopPropagation();
    const o = open.shown[open.active];
    if (o) choose(o); else close(true);
    return true;
  }
  if (e.key === 'Escape' || (e.altKey && e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); close(true); return true; }
  if (e.key === 'Tab') { if (open.input) e.preventDefault(); close(true); return true; }
  if (!open.input && e.key.length === 1) { e.preventDefault(); return true; } // a short list: no type-ahead behind the card
  return false;
}

/** Wire once: every dropdown on every page, now and later. */
export function selectPop() {
  // The browser opens its own list on mousedown: stop that and open ours.
  addEventListener('mousedown', (e) => {
    const select = e.target.closest?.('select');
    if (!ours(select) || e.button !== 0) return;
    e.preventDefault();
    select.focus({ preventScroll: true });
    openSelect(select);
  }, true);
  // Touch and pen: the browser's picker opens on the tap itself.
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const select = e.target.closest?.('select');
    if (!ours(select)) return;
    e.preventDefault();
    select.focus({ preventScroll: true });
    openSelect(select);
  }, true);
  addEventListener('click', (e) => { if (ours(e.target.closest?.('select'))) e.preventDefault(); }, true);

  addEventListener('keydown', (e) => {
    if (open && (e.target === open.input || e.target === open.anchor || e.target === open.select)) { onOpenKey(e); return; }
    const select = e.target;
    if (!ours(select) || e.ctrlKey || e.metaKey || e.isComposing) return;
    const opens = e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'));
    if (opens) { e.preventDefault(); openSelect(select); return; }
    // A letter on a long closed list opens it with the search started.
    if (!e.altKey && e.key.length === 1 && select.options.length >= MIN) { e.preventDefault(); openSelect(select, select, e.key); }
  }, true);

  addEventListener('focusout', (e) => {
    if (!open || (e.target !== open.anchor && e.target !== open.input && e.target !== open.select)) return;
    setTimeout(() => {
      if (!open) return;
      const at = document.activeElement;
      if (at !== open.anchor && at !== open.select && !open.box.contains(at)) close(false);
    }, 0);
  });
}
