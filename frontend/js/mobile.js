/* Phone and tablet only (up to 900px wide): the app bar, the edge navigation (a small handle on the left edge that
   opens a curved panel of module icons), the drawer's gestures, folding filters and a back-to-top button. Nothing here
   runs or shows on a laptop or desktop: every piece checks the width, and css/mobile.css draws them only inside its
   media queries. No page's own code or data is touched: the edge panel is
   built from the sidebar's links (so a user sees only the modules their role may open), and the filter fold only
   hides and shows the page's own controls. */
import '../css/mobile.css';
import { currentTheme, toggleTheme } from './theme-mode.js';
import { hasUnsaved } from './views/studio.js';

const PHONE = matchMedia('(max-width: 640px)');
const SMALL = matchMedia('(max-width: 900px)');
const $ = (s, r = document) => r.querySelector(s);

const UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const FILTER ='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';

const openMenu = () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); document.body.classList.add('m-drawer'); };
const closeMenu = () => { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); document.body.classList.remove('m-drawer'); };

/* ---------- App bar: the page's name, which fades in once the page's own heading scrolls away ---------- */
function appBar(view) {
  const top = $('.top');
  if (!top || top.dataset.m) return;
  top.dataset.m = '1';
  // Left: the logo with the app's name, which gives way to the page's name once its heading scrolls off.
  // Right: light / dark mode and the user's avatar (which opens the full menu).
  top.insertAdjacentHTML('beforeend', '<img class="m-mark" src="/images/logo-mark.png" alt="">' +
    '<span class="m-name"><span class="m-brand" aria-hidden="true"><b>BECQ</b><small>QA Manager</small></span><b class="m-title" aria-live="polite"></b></span>' +
    '<span class="sp"></span><button type="button" class="m-theme"></button><button type="button" class="m-me" aria-label="Open menu"></button>');
  $('.m-me', top).addEventListener('click', openMenu);
  const themeBtn = $('.m-theme', top);
  const paintTheme = () => {
    const dark = currentTheme() === 'dark';
    themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    themeBtn.innerHTML = dark ? SUN : MOON;
  };
  themeBtn.addEventListener('click', () => { toggleTheme(); themeBtn.classList.remove('m-spin'); void themeBtn.offsetWidth; themeBtn.classList.add('m-spin'); });
  document.addEventListener('themechange', paintTheme);
  paintTheme();
  const title = $('.m-title', top);
  let heading = null;
  const seen = new IntersectionObserver(([e]) => top.classList.toggle('m-titled', !e.isIntersecting), { root: view });
  const sync = () => {
    title.textContent = document.title.split(' · ')[0];
    const me = $('#nav .foot .av');
    $('.m-me', top).textContent = me ? me.textContent : '';
    const h = $('#view h1, #view h2');
    if (h !== heading) { if (heading) seen.unobserve(heading); heading = h; if (h) seen.observe(h); else top.classList.add('m-titled'); }
  };
  new MutationObserver(sync).observe($('title'), { childList: true });
  // Pages redraw their heading (a view switch, a reload of the list): follow the one on the page now.
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!heading || !heading.isConnected || heading !== $('#view h1, #view h2')) sync(); }); } }).observe(view, { childList: true, subtree: true });
  sync();
}

/* ---------- Edge navigation (phones and tablets): a slim handle on the left edge; a touch or a swipe from the edge
   bulges a curved panel out of the side with every module as an icon in the app's green. Sliding the finger up and down runs
   through them like a wheel, the one in the middle grows and shows its name, and letting go there opens it. ---------- */
const escText = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function edgeNav() {
  const root = document.createElement('div');
  root.className = 'm-edge';
  root.innerHTML = `<button type="button" class="m-edge-handle" aria-label="Quick navigation" aria-expanded="false"><i></i></button>
    <div class="m-edge-scrim"></div>
    <div class="m-edge-panel" role="dialog" aria-label="Quick navigation"><div class="m-edge-list" role="listbox"></div></div>
    <button type="button" class="m-edge-orb m-edge-theme"></button>
    <button type="button" class="m-edge-orb m-edge-me" aria-label="Open menu"></button>
    <button type="button" class="m-edge-label" tabindex="-1"></button>`;
  ($('#app') || document.body).append(root);
  const handle = $('.m-edge-handle', root), panel = $('.m-edge-panel', root), list = $('.m-edge-list', root), label = $('.m-edge-label', root);
  const themeOrb = $('.m-edge-theme', root), meOrb = $('.m-edge-me', root);
  let items = [], focus = 0, open = false, queued = false;

  const shape = () => {
    // The panel's outline: it ends level with the middle of each circle (see .m-edge-orb, 54px in from each end), so
    // nothing of it shows above the top circle or below the foot one; each circle sits alone in the round notch cut there.
    const w = panel.offsetWidth, h = panel.offsetHeight, t = 54, k = 14;
    panel.style.setProperty('clip-path', `path('M0 ${t} H${w - k} Q${w} ${t} ${w} ${t + k} V${h - t - k} Q${w} ${h - t} ${w - k} ${h - t} H0 Z')`);
  };
  // The circles: light / dark mode at the top, the signed-in user at the foot (opens the full menu).
  const paintOrbs = () => {
    const dark = currentTheme() === 'dark';
    themeOrb.innerHTML = dark ? SUN : MOON;
    themeOrb.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    const me = $('#nav .foot .av');
    meOrb.textContent = me ? me.textContent.trim() : '';
  };
  document.addEventListener('themechange', paintOrbs);
  themeOrb.addEventListener('click', () => {
    toggleTheme();
    themeOrb.classList.remove('m-spin'); void themeOrb.offsetWidth; themeOrb.classList.add('m-spin');
    if (open) rest(1800);
  });
  meOrb.addEventListener('click', () => { hide(); openMenu(); });
  const build = () => {
    const links = [...document.querySelectorAll('#nav a[href^="#"]')];
    items = links.map((a, i) => ({ href: a.getAttribute('href'), name: (a.querySelector('.lbl') || a).textContent.trim(), svg: a.querySelector('svg')?.outerHTML || '', on: a.classList.contains('on') }));
    list.innerHTML = items.map((it, i) => `<a href="${escText(it.href)}" role="option" data-i="${i}" aria-label="${escText(it.name)}"${it.on ? ' aria-selected="true"' : ''}>${it.svg}</a>`).join('');
    [...list.children].forEach((a, i) => { a.style.setProperty('--n', i); });
  };
  // The icon nearest the middle line is the one in focus; the others shrink and fade with distance, like a wheel.
  const wheel = () => {
    queued = false;
    const mid = list.scrollTop + list.clientHeight / 2;
    let best = 0, bestD = Infinity;
    [...list.children].forEach((a, i) => {
      const d = Math.abs(a.offsetTop + a.offsetHeight / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
      a.style.setProperty('--s', Math.max(0.78, 1.1 - d / 140).toFixed(3));
      a.style.setProperty('--o', Math.max(0.3, 1 - d / 150).toFixed(3));
    });
    if (best !== focus || !label.textContent) {
      const moved = best !== focus;
      focus = best;
      [...list.children].forEach((a, i) => a.classList.toggle('m-focus', i === best));
      label.textContent = items[best]?.name || '';
      label.classList.remove('m-pop'); void label.offsetWidth; label.classList.add('m-pop');
      if (moved) label.classList.remove('m-here');
      if (moved && open) { if (holding && navigator.vibrate) navigator.vibrate(6); steer(); }
    }
  };
  // Live: the icon the finger rests on for a moment opens behind the panel, which stays out, so running up and down
  // changes the page as it goes and wherever the finger stops, that page is open. A form with typing not saved waits
  // for the finger to lift instead (it asks once, not at every icon).
  let steerT = 0, steering = false, steeredAt = 0;
  const mark = () => {
    items.forEach((it, i) => { it.on = it.href === location.hash.split('?')[0] || location.hash.startsWith(`${it.href}/`); });
    [...list.children].forEach((a, i) => { if (items[i].on) a.setAttribute('aria-selected', 'true'); else a.removeAttribute('aria-selected'); });
  };
  const steer = () => {
    clearTimeout(steerT);
    steerT = setTimeout(() => {
      const it = items[focus];
      if (!open || !it || it.href === location.hash || hasUnsaved()) return;
      steering = true;
      steeredAt = Date.now();
      location.hash = it.href;
      label.classList.add('m-here');
    }, 340);
  };
  list.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(wheel); } }, { passive: true });

  const show = () => {
    if (open) return;
    open = true;
    build();
    paintOrbs();
    root.classList.add('open');
    handle.setAttribute('aria-expanded', 'true');
    shape();
    const at = Math.max(0, items.findIndex((it) => it.on));
    const a = list.children[at];
    if (a) list.scrollTop = a.offsetTop - (list.clientHeight - a.offsetHeight) / 2;
    label.textContent = '';
    wheel();
  };
  const hide = () => {
    if (!open) return;
    open = false;
    clearTimeout(idle);
    clearTimeout(steerT);
    label.classList.remove('m-here');
    root.classList.remove('open');
    handle.setAttribute('aria-expanded', 'false');
  };
  const goFocus = () => { const it = items[focus]; hide(); if (it && it.href !== location.hash) location.hash = it.href; };

  // The panel is there only while it is being touched or scrolled: once the finger is off and the list is still for a
  // moment, it slides back into the edge.
  let idle = 0, holding = false, lastTouch = 0;
  const rest = (ms = 1000) => { clearTimeout(idle); idle = setTimeout(() => { if (!holding) hide(); }, ms); };
  list.addEventListener('scroll', () => { if (open && !holding) rest(); }, { passive: true });

  handle.addEventListener('click', () => { if (Date.now() - lastTouch < 700) return; if (open) hide(); else { show(); rest(1600); } });
  // The click a browser sends after a tap on the handle lands on the scrim (the handle steps aside as the panel opens).
  $('.m-edge-scrim', root).addEventListener('click', () => { if (Date.now() - lastTouch > 450) hide(); });
  label.addEventListener('click', goFocus);
  list.addEventListener('click', (e) => { if (e.target.closest('a')) hide(); });
  // A page the panel itself opened keeps the panel out (marked as the page now open); any other change of page puts it away.
  addEventListener('hashchange', () => {
    if (steering) { steering = false; mark(); if (!holding) rest(1400); return; }
    hide();
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('resize', () => { if (open) shape(); });

  // Touching the handle brings it out at once; a swipe in from the edge does too. Still holding, the finger runs through
  // the icons; letting go after a slide opens the one in the middle, letting go without one just lets it slide away.
  // Nothing opens while the page is being scrolled: a finger that moves up or down first is scrolling the page, and a
  // touch that only stops a page still gliding is not a tap. Only a still tap on the handle or a slide to the right does.
  let start = null, pageMoved = 0;
  // (A new page drawn by the panel resets its own scroll: that is not the user scrolling, so the panel stays.)
  document.addEventListener('scroll', (e) => { if (root.contains(e.target) || Date.now() - steeredAt < 900) return; pageMoved = Date.now(); if (open && !holding) hide(); }, { capture: true, passive: true });
  addEventListener('touchstart', (e) => {
    if (!SMALL.matches || e.touches.length !== 1 || $('#nav').classList.contains('open') || document.documentElement.classList.contains('scan-only')) return;
    lastTouch = Date.now();
    const t = e.touches[0];
    if (open && (panel.contains(e.target) || label.contains(e.target))) { holding = true; clearTimeout(idle); return; }
    const onHandle = handle.contains(e.target);
    if (open || (!onHandle && t.clientX > 22)) return;
    start = { x: t.clientX, y: t.clientY, at: Date.now(), top: 0, scrub: false, opened: false, moved: false, onHandle, gliding: Date.now() - pageMoved < 300 };
    // Holding the handle still for a moment brings it out too, ready for the finger to run up and down.
    if (onHandle && !start.gliding) {
      const s = start;
      setTimeout(() => { if (start === s && !s.moved && !s.opened) { show(); holding = true; clearTimeout(idle); s.opened = true; s.top = list.scrollTop; } }, 420);
    }
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!start) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x, dy = t.clientY - start.y;
    if (!start.opened) {
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) start.moved = true;
      if (Math.abs(dy) > 10 && Math.abs(dy) > dx) { start = null; return; } // the page is being scrolled
      if (dx > 14 && dx >= Math.abs(dy)) { show(); holding = true; clearTimeout(idle); start.opened = true; start.y = t.clientY; start.top = list.scrollTop; }
    }
    if (start.opened) {
      const dy = t.clientY - start.y;
      if (Math.abs(dy) > 8) start.scrub = true;
      list.scrollTop = start.top + dy * 1.6;
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });
  const release = () => {
    const s = start; start = null;
    lastTouch = Date.now();
    // A still, short tap on the handle (not one that stopped the page gliding) brings the panel out for a moment.
    if (s && !s.opened) {
      if (s.onHandle && !s.moved && !s.gliding && Date.now() - s.at < 450) { show(); rest(1600); }
      return;
    }
    if (!holding) return;
    holding = false;
    if (s && s.opened && s.scrub) { goFocus(); return; }
    if (open) rest();
  };
  addEventListener('touchend', release, { passive: true });
  addEventListener('touchcancel', release, { passive: true });
}
/* ---------- Scrolling: the app bar's shadow once the page moves; a back-to-top button ---------- */
function scrolling(view) {
  const up = document.createElement('button');
  up.type = 'button';
  up.className = 'm-up';
  up.setAttribute('aria-label', 'Back to top');
  up.innerHTML = UP;
  ($('#app') || document.body).append(up);
  up.addEventListener('click', () => view.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  view.addEventListener('scroll', () => {
    const y = view.scrollTop;
    up.classList.toggle('on', y > 700);
    $('.top').classList.toggle('m-scrolled', y > 4);
  }, { passive: true });
}

/* ---------- Drawer gestures: swipe in from the left edge to open, swipe left to close ---------- */
function gestures() {
  let x0 = null, y0 = 0, from = '';
  addEventListener('touchstart', (e) => {
    if (!SMALL.matches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const open = $('#nav').classList.contains('open');
    if (!open) return;
    x0 = t.clientX; y0 = t.clientY; from = open ? 'open' : 'edge';
  }, { passive: true });
  addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - x0, dy = Math.abs(t.clientY - y0);
    if (dy < 60) { if (from === 'open' && dx < -60) closeMenu(); }
    x0 = null;
  }, { passive: true });
}

/* ---------- Filters: on a phone the search stays; the other controls fold behind a "Filters" button ---------- */
function foldFilters(view) {
  const fold = () => {
    view.querySelectorAll('.filters').forEach((f) => {
      if (f.dataset.mFold) return;
      // The search and any main button (such as + Add user) always stay in sight; the rest folds.
      const keep = (c) => c.matches('.grow, .search, .btn.pri') || c.querySelector('input[type=search], [data-search], .btn.pri');
      [...f.children].filter(keep).forEach((c) => c.classList.add('m-keep'));
      const rest = [...f.children].filter((c) => !keep(c));
      if (rest.length < 2) return;
      f.dataset.mFold = '1';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'm-fold';
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = `${FILTER}<span>Filters</span><i class="m-n" hidden></i>`;
      const search = f.querySelector('.grow, .search') || f.firstElementChild;
      search.after(button);
      // The list's search pill names whatever control the pointer is over; a tap on this button is not one of them.
      button.addEventListener('pointerover', (e) => e.stopPropagation());
      const count = () => {
        const n = [...f.querySelectorAll('select')].filter((s) => s.selectedIndex > 0).length + [...f.querySelectorAll('input[type=date], input[type=checkbox]')].filter((i) => (i.type === 'checkbox' ? i.checked : i.value)).length;
        const badge = $('.m-n', button);
        badge.hidden = !n;
        badge.textContent = n;
      };
      button.addEventListener('click', () => {
        const open = f.classList.toggle('m-open');
        button.setAttribute('aria-expanded', String(open));
      });
      f.addEventListener('change', count);
      count();
    });
  };
  new MutationObserver(fold).observe(view, { childList: true, subtree: true });
  fold();
}

/* ---------- Tabs: the active one scrolls into view ---------- */
function tabsIntoView(view) {
  const centre = () => view.querySelectorAll(':is(.tabs, .rq-tabs, .acc-sw-status) :is(.on, [aria-selected=true], .active)').forEach((t) => {
    const strip = t.parentElement;
    if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft = t.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2;
  });
  new MutationObserver(() => requestAnimationFrame(centre)).observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

/* ---------- Table cards: which cell is the tick, the row number, the buttons, the title ---------- */
const NUMBER_HEAD = /^(#|s\.?\s?no\.?|sl\.?\s?no\.?|no\.?)$/i;
function cardCells(view) {
  let queued = false;
  const mark = () => {
    queued = false;
    // Tables with many columns become cards on a tablet too (two to a row); short ones stay tables there.
    view.querySelectorAll('.tbl').forEach((t) => t.classList.toggle('m-wide', t.querySelectorAll('thead th').length >= 7));
    view.querySelectorAll('.tbl tbody tr').forEach((tr) => {
      if (tr.dataset.mCard === String(tr.cells.length)) return;
      tr.dataset.mCard = String(tr.cells.length);
      let head = null;
      [...tr.cells].forEach((td) => {
        td.classList.remove('m-pick', 'm-num', 'm-act', 'm-head');
        const text = td.textContent.replace(/[\s⋯…]+/g, '');
        const toggle = td.querySelector('.set-switch, [role=switch], .switch, .toggle-switch');
        const onlyTick = !toggle && td.querySelector('input[type=checkbox], input[type=radio]') && !text;
        const onlyButtons = !onlyTick && td.querySelector('button, a.btn, .row-act, .ra-more') && text.length < 3 && !td.querySelector('.set-switch, [role=switch], input[type=checkbox]');
        if (onlyTick) td.classList.add('m-pick');
        else if (NUMBER_HEAD.test((td.dataset.l || '').trim())) td.classList.add('m-num');
        else if (onlyButtons || td.matches('.act-cell')) td.classList.add('m-act');
        else if (!head && text) { head = td; td.classList.add('m-head'); }
      });
    });
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(mark); } }).observe(view, { childList: true, subtree: true });
  mark();
}

/* ---------- Back arrow (phones): every page below a menu page has one in front of its title. Most pages draw their own
   (core.js pageHead); the rest get one here, pointing one level out the same way (a record or form to its list, an edit
   page to its record). A full-page form's close cross shows as the arrow: the same link, so its unsaved-changes check
   still runs. Nothing here shows on a tablet or a desktop. ---------- */
const BACK = '<svg class="ic m-back-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
function backTarget(hash = location.hash) {
  const [key = 'dashboard', ...params] = hash.replace(/^#/, '').split('?')[0].split('/').filter(Boolean);
  if (!params.length || key === 'compliance') return '';
  if (params.length > 1 && ['edit', 'scan'].includes(params[1])) return `#${key}/${params[0]}`;
  return `#${key}`;
}
function backArrows(view) {
  let queued = false;
  const shown = (e) => e.getClientRects().length > 0;
  const fix = () => {
    queued = false;
    for (const x of view.querySelectorAll('.st-top > a[aria-label="Close"]:not(.m-back-x)')) { x.classList.add('m-back-x'); x.insertAdjacentHTML('beforeend', BACK); }
    if (!PHONE.matches) return;
    const href = backTarget();
    if (!href || [...view.querySelectorAll('.back-btn, .m-back, .st-top > a')].some(shown)) return;
    const h = view.querySelector('h1, h2');
    if (h) h.insertAdjacentHTML('afterbegin', `<a class="back-btn m-back" href="${escText(href)}" aria-label="Back" title="Back">${BACK}</a>`);
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(fix); } }).observe(view, { childList: true, subtree: true });
  PHONE.addEventListener('change', fix);
  fix();
}

/** Wire once, after the shell is on the page. */export function mobileLayer() {
  const view = $('#view');
  if (!view) return;
  appBar(view);
  backArrows(view);
  // The drawer's rows get their place in line, so they can slide in one after another.
  const stagger = () => [...$('#nav').children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 24)));
  new MutationObserver(stagger).observe($('#nav'), { childList: true });
  stagger();
  edgeNav();
  scrolling(view);
  gestures();
  foldFilters(view);
  tabsIntoView(view);
  cardCells(view);
  // Drawer links close the drawer (the shell also closes it on every page change).
  $('#nav').addEventListener('click', (e) => { if (e.target.closest('a[href]') && SMALL.matches) closeMenu(); });
  $('#scrim').addEventListener('click', closeMenu);
  const mark = () => document.documentElement.classList.toggle('m-phone', PHONE.matches);
  PHONE.addEventListener('change', mark);
  mark();
}
