/* Ctrl+K search over clients, machines and requests. */
import { $, $$, MODALITIES, REQUEST_STATUS, debounce, esc, get, query } from './core.js';

let el = null;
let hits = [];
let active = 0;
let asked = 0;

function close() {
  if (el) el.remove();
  el = null;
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
    return `${head}<a href="${esc(hit.href)}" role="option" data-i="${i}" class="${i === active ? 'on' : ''}"><b>${esc(hit.title)}</b><span>${esc(hit.detail)}</span></a>`;
  }).join('');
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
    ...found.clients.map((c) => ({ group: 'Clients', title: c.name, detail: `${c.clientCode} · ${c.city}${c.active ? '' : ' · inactive'}`, href: `#client-dashboard/${c.id}` })),
    ...found.equipment.map((m) => ({ group: 'Machines', title: m.serialNo, detail: `${MODALITIES[m.modality]} · ${m.clientName}`, href: `#equipment-register/${m.id}` })),
    ...found.requests.map((r) => ({ group: 'Requests', title: r.requestNo, detail: `${REQUEST_STATUS[r.status]} · ${r.clientName}`, href: `#service/${r.id}` }))
  ];
  active = 0;
  draw('Nothing found');
}

export function openPalette() {
  if (el) return;
  hits = [];
  el = document.createElement('div');
  el.id = 'palette';
  el.innerHTML = '<div class="palette-box" role="dialog" aria-modal="true" aria-label="Search"><input type="search" placeholder="Search clients, serial numbers, requests…" aria-label="Search" autocomplete="off" spellcheck="false"><div class="palette-list" role="listbox"></div></div>';
  document.body.append(el);
  const box = $('input', el);
  const run = debounce(() => search(box.value), 180);
  box.addEventListener('input', run);
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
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
