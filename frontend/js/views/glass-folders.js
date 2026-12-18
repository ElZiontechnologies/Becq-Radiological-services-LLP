/*
 * Client Dashboard folders as glass folders: a painted back panel behind a pane of frosted glass. Hovering turns the glass into a quick look: the folder's three most urgent clients, each with its QA due
 * ("Overdue 12d", "Due in 9d") and a click away from its page; nothing pops out of the folder. A click opens the folder (its clients' table) with the glass falling open. The ··· key holds the folder's other actions: add a client, import clients into it from Excel, rename right on the glass,
 * and delete by holding the key down (a folder with clients still asks where they go).
 */
import '../../css/folders.css';
import { $, $$, can, esc, plural, put, toast } from '../core.js';
import { artFor, paintArt } from '../folder-art.js';
import { initials, joined } from '../domain.js';

/** File sheets that rise out of a folder while the pointer is on it. */
export const SHEETS = 3;

const ARRIVE = 'gf-arrive';
/** True once, on the first drawing of a folder's clients opened from its glass folder: its table then unfolds. */
export function arrivedFrom(folder) {
  const code = sessionStorage.getItem(ARRIVE);
  sessionStorage.removeItem(ARRIVE);
  return code === folder;
}

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const DOTS = svg('<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>');
const PLUS = svg('<path d="M12 5v14M5 12h14"/>');
const UPLOAD = svg('<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>');
const PEN = svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>');
const BIN = svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');

/** Worst QA health first, then the earliest due (most overdue) first, so the clients that need a visit are on show. */
const RANK = { RED: 0, AMBER: 1, GREEN: 2, NONE: 3 };
export const bySheetOrder = (a, b) => (RANK[a.health] ?? 4) - (RANK[b.health] ?? 4) ||
  (a.earliestDue || '9999').localeCompare(b.earliestDue || '9999') || a.name.localeCompare(b.name);

const TONE = { RED: 'red', AMBER: 'amber', GREEN: 'green', NONE: 'grey' };
const HEALTH_WORD = { RED: 'QA overdue', AMBER: 'QA due soon', GREEN: 'All QA valid', NONE: 'No machines' };

const DAY = 864e5;
/** What a sheet says about its client's QA, in a few characters: "Overdue 12d", "Due in 9d", "Due Jan 2028". */
export function dueWord(c, today = new Date()) {
  if (!c.machines) return 'No machines';
  if (!c.earliestDue) return HEALTH_WORD[c.health] || '';
  const due = new Date(`${c.earliestDue}T00:00:00`);
  const days = Math.round((due - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / DAY);
  if (days < 0) return `Overdue ${-days}d`;
  if (days === 0) return 'Due today';
  if (c.health !== 'GREEN' || days <= 60) return `Due in ${days}d`;
  return `Due ${due.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`;
}

/** One line of the quick look: a link straight to that client, with its QA due. */
function peekRow(c) {
  const due = dueWord(c);
  return `<a class="gf-peek-row ${TONE[c.health] || 'grey'}" href="#client-dashboard/${encodeURIComponent(c.id)}" tabindex="-1"
      title="${esc(joined([c.name, c.city, c.machines ? plural(c.machines, 'machine') : '', due]))}">
    <i aria-hidden="true"></i><span class="gf-peek-name">${esc(c.name)}</span><span class="gf-peek-due">${esc(due)}</span>
  </a>`;
}

/** The quick look the glass turns into on hover: the folder's most urgent clients, each a click from its page. */
function peek(f, firsts) {
  if (!firsts.length) {
    return `<div class="gf-peek" aria-hidden="true"><span class="gf-peek-head">No clients yet</span>${can.editClients()
      ? `<a class="gf-peek-add" href="#client-dashboard/new?type=${encodeURIComponent(f.code)}" tabindex="-1">${PLUS}<span>Add the first client</span></a>` : ''}</div>`;
  }
  const urgent = firsts.some((c) => c.health === 'RED' || c.health === 'AMBER');
  return `<div class="gf-peek" aria-hidden="true">
    <span class="gf-peek-head">${urgent ? 'Needs a visit' : 'Next due'}</span>
    ${firsts.map(peekRow).join('')}
  </div>`;
}

/** One folder. `firsts` are its most urgent clients (already sorted); `open` is the folder's client list. */
export function glassFolder(f, firsts, open) {
  const { name: art, seed } = artFor(f.code);
  const pills = [['red', f.overdue, 'overdue'], ['amber', f.dueSoon, 'due soon']]
    .filter(([, n]) => n).map(([tone, n, word]) => `<span class="gf-pill ${tone}"><i></i>${n} ${word}</span>`).join('') ||
    (f.machines ? '<span class="gf-pill green"><i></i>All QA on time</span>' : '');
  // The folder itself opens on a click, so the menu holds only the other actions (none for a viewer: no ··· then).
  const items = [
    can.editClients('CREATE') && ['add', PLUS, 'Add a client here'],
    can.editClients('CREATE') && ['import', UPLOAD, 'Import into this folder'],
    f.canDelete && ['rename', PEN, 'Rename on the glass'],
    f.canDelete && ['delete', BIN, 'Hold to delete', 'danger']
  ].filter(Boolean);
  return `<article class="gf" data-folder="${esc(f.code)}" data-open="${open}" tabindex="0" role="link"
      aria-label="${esc(`${f.name} folder, ${plural(f.clients, 'client')}. Press Enter to open it`)}">
    <div class="gf-body">
      <div class="gf-back"><canvas data-art="${art}" data-seed="${seed}" width="360" height="240" aria-hidden="true"></canvas></div>
      <div class="gf-glass">
        <img class="gf-brand" src="/images/logo-mark.svg" alt="" width="20" height="20" aria-hidden="true">
        <div class="gf-top">
          <span class="gf-mark" aria-hidden="true">${esc(initials(f.name))}</span>
          ${items.length ? `<div class="gf-keys">
            <button type="button" class="gf-key" data-gf-menu aria-haspopup="menu" aria-expanded="false" aria-label="${esc(f.name)} actions" title="Actions">${DOTS}</button>
          </div>` : ''}
        </div>
        <div class="gf-title">
          <b class="gf-name">${esc(f.name)}</b>
          <span class="gf-sub">${esc(f.subtitle || 'Folder')}</span>
        </div>
        <div class="gf-foot">
          <span class="gf-count"><b data-roll="${f.clients}">${f.clients}</b>${f.clients === 1 ? 'client' : 'clients'}${f.machines ? ` · ${esc(plural(f.machines, 'machine'))}` : ''}</span>
          <span class="gf-pills">${pills}</span>
        </div>
        ${peek(f, firsts)}
      </div>
      ${items.length ? `<div class="gf-menu" role="menu" hidden>` : ''}${items.map(([act, ic, label, tone]) =>
        `<button type="button" role="menuitem" class="gf-item${tone ? ` ${tone}` : ''}" data-gf-act="${act}">${ic}<span>${label}</span>${act === 'delete' ? '<i class="gf-hold" aria-hidden="true"></i>' : ''}</button>`).join('')}${items.length ? '</div>' : ''}
    </div>
  </article>`;
}

/** The folder that makes a folder: an empty pane of glass with a plus. */
export function newFolder() {
  return `<article class="gf gf-new" data-folder="NEW" tabindex="0" role="button" aria-label="New folder">
    <div class="gf-body"><div class="gf-back"></div><div class="gf-glass">
      <span class="gf-plus" aria-hidden="true">${PLUS}</span><b>New folder</b><small>Make your own group</small>
    </div></div>
  </article>`;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts a number up from nought. */
function roll(el) {
  const end = Number(el.dataset.roll);
  if (!end || reduced()) return;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / 900);
    el.textContent = String(Math.round(end * (1 - Math.pow(1 - t, 3))));
    if (t < 1 && el.isConnected) requestAnimationFrame(step);
  };
  el.textContent = '0';
  requestAnimationFrame(step);
}

/**
 * Brings the folders in `grid` to life. `folders` are the server's folders; `on` has newFolder(), remove(folder, card)
 * for a folder with clients (it asks where they go), removeEmpty(folder) and changed() to draw them again.
 */
export function wireGlassFolders(grid, folders, on) {
  const cards = $$('.gf', grid);
  cards.forEach((card, i) => card.style.setProperty('--i', String(i)));
  paintArt(grid);

  // In as they scroll into view, one after another.
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    $$('[data-roll]', e.target).forEach(roll);
    seen.unobserve(e.target);
  }), { threshold: 0.15 });
  cards.forEach((card) => seen.observe(card));

  const folderOf = (card) => folders.find((f) => f.code === card.dataset.folder);
  const menuOf = (card) => $('.gf-menu', card);

  const closeMenu = (card) => {
    const menu = card && menuOf(card);
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    card.classList.remove('menu');
    $('[data-gf-menu]', card).setAttribute('aria-expanded', 'false');
  };
  // The folder's clients open straight away; their table unfolds as it arrives (see ARRIVE).
  const enter = (card) => {
    closeMenu(card);
    sessionStorage.setItem(ARRIVE, card.dataset.folder);
    location.hash = card.dataset.open;
  };

  // A light lean towards the pointer.
  cards.forEach((card) => {
    if (card.dataset.folder === 'NEW') return;
    card.addEventListener('pointermove', (e) => {
      if (reduced() || e.pointerType === 'touch') return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--px', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
      card.style.setProperty('--py', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
    });
    card.addEventListener('pointerleave', () => { card.style.setProperty('--px', '0'); card.style.setProperty('--py', '0'); });
  });

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.gf');
    if (!card) return;
    if (card.dataset.folder === 'NEW') { on.newFolder(); return; }
    if (card.classList.contains('naming')) return;
    const menuKey = e.target.closest('[data-gf-menu]');
    if (menuKey) {
      const menu = menuOf(card);
      const show = menu.hidden;
      cards.forEach(closeMenu);
      if (show) {
        menu.hidden = false;
        card.classList.add('menu');
        menuKey.setAttribute('aria-expanded', 'true');
        $('.gf-item', menu).focus();
      }
      return;
    }
    const item = e.target.closest('[data-gf-act]');
    if (item) {
      const act = item.dataset.gfAct;
      if (act === 'delete') return; // held, not clicked
      closeMenu(card);
      if (act === 'add') location.hash = `#client-dashboard/new?type=${encodeURIComponent(card.dataset.folder)}`;
      if (act === 'rename') rename(card, folderOf(card), on.changed);
      if (act === 'import' && on.importInto) on.importInto(card.dataset.folder);
      return;
    }
    if (e.target.closest('.gf-menu')) return;
    if (e.target.closest('.gf-peek a')) return; // a quick-look line opens its own client
    e.preventDefault();
    enter(card);
  });

  grid.addEventListener('keydown', (e) => {
    const card = e.target.closest('.gf');
    if (!card) return;
    if (e.key === 'Escape') {
      if (card.classList.contains('menu')) { closeMenu(card); $('[data-gf-menu]', card).focus(); }
      return;
    }
    if (e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (card.dataset.folder === 'NEW') on.newFolder();
    else enter(card);
  });

  // Holding the delete item fills it; letting go early cancels.
  grid.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('[data-gf-act="delete"]');
    if (!item) return;
    e.preventDefault();
    holdToDelete(item, () => {
      const card = item.closest('.gf');
      const folder = folderOf(card);
      closeMenu(card);
      if (folder.clients) on.remove(folder);
      else dissolve(card, () => on.removeEmpty(folder));
    });
  });
  grid.addEventListener('keydown', (e) => {
    const item = e.target.closest('[data-gf-act="delete"]');
    if (!item || (e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
    e.preventDefault();
    item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const up = (k) => { if (k.key === e.key) { item.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); removeEventListener('keyup', up); } };
    addEventListener('keyup', up);
  });

  const outside = (e) => {
    if (!grid.isConnected) { removeEventListener('pointerdown', outside, true); removeEventListener('keydown', escape); return; }
    cards.forEach((card) => {
      if (card.contains(e.target)) return;
      closeMenu(card);
    });
  };
  const escape = (e) => { if (e.key === 'Escape' && grid.isConnected && !grid.contains(e.target)) cards.forEach(closeMenu); };
  addEventListener('pointerdown', outside, true);
  addEventListener('keydown', escape);
}

const HOLD_MS = 1100;

function holdToDelete(item, done) {
  item.classList.add('holding');
  item.style.setProperty('--hold', `${HOLD_MS}ms`);
  const timer = setTimeout(() => { stop(); done(); }, HOLD_MS);
  const stop = () => {
    clearTimeout(timer);
    item.classList.remove('holding');
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    item.removeEventListener('pointerleave', stop);
  };
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
  item.addEventListener('pointerleave', stop);
}

/** The sheets drift off, the glass fogs over and the folder falls away; then it is deleted. */
function dissolve(card, done) {
  if (reduced()) { done(); return; }
  card.classList.add('gone');
  setTimeout(done, 650);
}

/** The name and sub name turn into fields on the glass; Enter saves, Escape puts the old ones back. */
function rename(card, folder, changed) {
  const title = $('.gf-title', card);
  const before = title.innerHTML;
  card.classList.add('naming');
  title.innerHTML = `<form class="gf-rename" novalidate>
    <input name="name" maxlength="40" value="${esc(folder.name)}" aria-label="Folder name" required>
    <input name="subtitle" maxlength="60" value="${esc(folder.subtitle || '')}" placeholder="Sub folder name" aria-label="Sub folder name">
    <span class="gf-hint">Enter saves · Esc cancels</span>
  </form>`;
  const form = $('form', title);
  const name = form.elements.name;
  name.focus();
  name.select();
  const finish = () => { card.classList.remove('naming'); };
  const cancel = () => { title.innerHTML = before; finish(); card.focus(); };
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } });
  form.addEventListener('focusout', () => setTimeout(() => { if (form.isConnected && !form.contains(document.activeElement)) cancel(); }, 0));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = { name: name.value.trim().replace(/\s+/g, ' '), subtitle: form.elements.subtitle.value.trim() };
    if (!v.name) { name.classList.add('bad'); name.focus(); return; }
    if (v.name === folder.name && v.subtitle === (folder.subtitle || '')) { cancel(); return; }
    form.inert = true;
    try {
      await put(`/api/clients/folders/${encodeURIComponent(folder.code)}`, v);
      card.classList.add('etched');
      toast('Folder renamed');
      finish();
      await changed();
    } catch (error) {
      form.inert = false;
      name.classList.add('bad');
      name.focus();
      toast(error.message, 'bad');
    }
  });
}
