/* Ctrl+K search over clients, machines and requests, drawn like a Spotlight bar (css/spotlight.css): a pill that
   opens with a blur, shortcuts that slide out of it on hover, and a placeholder that turns into what is hovered. */
import { $, $$, MODALITIES, REQUEST_STATUS, debounce, esc, get, query } from './core.js';
import { blobFilter, morphPlaceholder } from './spotlight.js';

let el = null;
let hits = [];
let active = 0;
let asked = 0;
let fresh = false; // new results fade in one after another; arrow keys only move the highlight

const PLACEHOLDER = 'Search clients, serial numbers, requests…';
const SVG = (path) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const GLYPHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  Clients: '<path d="M3 21V8l6-4 6 4v13"/><path d="M15 21V11h6v10"/><path d="M7 10h4M7 14h4M7 18h4"/>',
  Machines: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><circle cx="12" cy="10" r="3"/>',
  Requests: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  Scheduler: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>'
};
/** Shortcuts beside the bar: where they go, the name the placeholder shows, their icon. */
const SHORTCUTS = [['#client-dashboard', 'Client Dashboard', 'Clients'], ['#equipment-register', 'Equipment Register', 'Machines'],
  ['#service', 'ULR', 'Requests'], ['#scheduler', 'Scheduler', 'Scheduler']];

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function close() {
  if (!el) return;
  const node = el;
  el = null;
  if (calm()) { node.remove(); return; }
  node.classList.add('sp-out');
  setTimeout(() => node.remove(), 220);
}

export { close as closePalette };

function draw(message) {
  const list = $('.palette-list', el);
  if (!hits.length) {
    list.innerHTML = `<div class="palette-empty">${esc(message)}</div>`;
    return;
  }
  let group = '';
  list.innerHTML = hits.map((hit, i) => {
    const head = hit.group === group ? '' : `<div class="palette-group">${esc(hit.group)}</div>`;
    group = hit.group;
    return `${head}<a href="${esc(hit.href)}" role="option" data-i="${i}" class="${i === active ? 'on' : ''}">` +
      `<span class="sp-hit-ic">${SVG(GLYPHS[hit.group])}</span><span class="sp-hit-t"><b>${esc(hit.title)}</b><span>${esc(hit.detail)}</span></span>` +
      `<span class="sp-hit-go">${SVG(GLYPHS.chevron)}</span></a>`;
  }).join('');
  if (fresh && !calm()) {
    $$('a', list).forEach((a, i) => a.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: Math.min(i, 10) * 45, easing: 'ease-out', fill: 'backwards' }));
  }
  fresh = false;
  const on = $('a.on', list);
  if (on) on.scrollIntoView({ block: 'nearest' });
}

async function search(text) {
  const mine = ++asked;
  if (text.trim().length < 2) {
    hits = [];
    draw('Type at least 2 characters');
    return;
  }
  let found;
  try {
    found = await get('/api/search' + query({ q: text }));
  } catch (error) {
    if (el && mine === asked) { hits = []; draw(error.message); }
    return;
  }
  // A slower answer to an earlier keystroke must not replace a newer one.
  if (!el || mine !== asked) return;
  hits = [
    ...found.clients.map((c) => ({ group: 'Clients', title: c.name, detail: `${c.clientCode}${c.city ? ` · ${c.city}` : ''}${c.active ? '' : ' · inactive'}`, href: `#client-dashboard/${c.id}` })),
    ...found.equipment.map((m) => ({ group: 'Machines', title: m.serialNo, detail: `${MODALITIES[m.modality]} · ${m.clientName}`, href: `#equipment-register/${m.id}` })),
    ...found.requests.map((r) => ({ group: 'Requests', title: r.requestNo, detail: `${REQUEST_STATUS[r.status]} · ${r.clientName}`, href: `#service/${r.id}` }))
  ];
  active = 0;
  fresh = true;
  draw('Nothing found');
}

export function openPalette() {
  if (el) return;
  hits = [];
  blobFilter();
  el = document.createElement('div');
  el.id = 'palette';
  el.innerHTML = `<div class="sp-row"><div class="sp-goo">
      <div class="palette-box" role="dialog" aria-modal="true" aria-label="Search">
        <div class="sp-bar">${SVG(GLYPHS.search)}<div class="sp-field"><span class="sp-ph" aria-hidden="true">${esc(PLACEHOLDER)}</span>
          <input type="search" placeholder=" " aria-label="Search" autocomplete="off" spellcheck="false"></div></div>
        <div class="palette-list" role="listbox"></div>
      </div>
      ${SHORTCUTS.map(([href, label, glyph], i) => `<a class="sp-short" href="${href}" data-label="${esc(label)}" aria-label="${esc(label)}" title="${esc(label)}" data-n="${i}">${SVG(GLYPHS[glyph])}</a>`).join('')}
    </div></div>`;
  document.body.append(el);
  const box = $('input', el);
  const ph = $('.sp-ph', el);
  const run = debounce(() => search(box.value), 180);
  box.addEventListener('input', run);
  box.addEventListener('input', () => ph.classList.remove('cover'));
  // The placeholder becomes the name of what is hovered: a shortcut, or a result (shown over the typed text).
  el.addEventListener('pointerover', (e) => {
    const short = e.target.closest('.sp-short');
    const hit = e.target.closest('.palette-list a');
    if (short) morphPlaceholder(ph, short.dataset.label);
    else if (hit) { morphPlaceholder(ph, hits[Number(hit.dataset.i)]?.title || PLACEHOLDER); ph.classList.add('cover'); }
  });
  el.addEventListener('pointerout', (e) => {
    const from = e.target.closest('.sp-short, .palette-list a');
    if (from && !from.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('.sp-short, .palette-list a')) {
      ph.classList.remove('cover');
      morphPlaceholder(ph, PLACEHOLDER);
    }
  });
  el.addEventListener('mousedown', (e) => { if (e.target === el || e.target.classList.contains('sp-row')) close(); });
  el.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (!hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
      draw('');
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const link = $$('a', el)[active];
      if (link) link.click();
    }
  });
  draw('Type at least 2 characters');
  box.focus();
}
