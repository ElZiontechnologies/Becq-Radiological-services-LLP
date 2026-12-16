/* Phone and tablet only (up to 900px wide): the app bar, the bottom tab bar, the drawer's gestures, folding filters
   and a back-to-top button. Nothing here runs or shows on a laptop or desktop: every piece checks the width, and
   css/mobile.css draws them only inside its media queries. No page's own code or data is touched: the tab bar is
   built from the sidebar's links (so a user sees only the modules their role may open), and the filter fold only
   hides and shows the page's own controls. */
import '../css/mobile.css';

const PHONE = matchMedia('(max-width: 640px)');
const SMALL = matchMedia('(max-width: 900px)');
const $ = (s, r = document) => r.querySelector(s);

/** The four modules on the bar, in this order of preference; More opens the drawer for the rest. */
const PREFERRED = ['dashboard', 'client-dashboard', 'equipment-register', 'qa', 'srf', 'service', 'scheduler', 'accounts'];
const SHORT = { dashboard: 'Home', 'client-dashboard': 'Clients', 'equipment-register': 'Equipment', qa: 'QA', srf: 'Requests', service: 'ULR', scheduler: 'Schedule', accounts: 'Accounts' };
const MORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>';
const UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
const FILTER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';

const openMenu = () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); document.body.classList.add('m-drawer'); };
const closeMenu = () => { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); document.body.classList.remove('m-drawer'); };

/* ---------- App bar: the page's name, which fades in once the page's own heading scrolls away ---------- */
function appBar(view) {
  const top = $('.top');
  if (!top || top.dataset.m) return;
  top.dataset.m = '1';
  top.insertAdjacentHTML('beforeend', '<img class="m-mark" src="/images/logo-mark.png" alt=""><b class="m-title" aria-live="polite"></b><span class="sp"></span><button type="button" class="m-me" aria-label="Open menu"></button>');
  $('.m-me', top).addEventListener('click', openMenu);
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

/* ---------- Bottom tab bar (phones) ---------- */
function tabBar() {
  const bar = document.createElement('nav');
  bar.className = 'm-tabs';
  bar.setAttribute('aria-label', 'Quick links');
  ($('#app') || document.body).append(bar);
  const draw = () => {
    const links = [...document.querySelectorAll('#nav a[href^="#"]')];
    const byKey = new Map(links.map((a) => [a.getAttribute('href').slice(1).split('/')[0], a]));
    const keys = PREFERRED.filter((k) => byKey.has(k)).slice(0, 4);
    const current = location.hash.slice(1).split(/[/?]/)[0] || 'dashboard';
    const onMore = !keys.includes(current);
    bar.innerHTML = keys.map((k) => {
      const a = byKey.get(k);
      const svg = a.querySelector('svg')?.outerHTML || '';
      const count = a.querySelector('.nav-count') ? `<i class="m-dot">${a.querySelector('.nav-count').textContent}</i>` : '';
      return `<a href="#${k}" class="${k === current ? 'on' : ''}" ${k === current ? 'aria-current="page"' : ''}><span class="m-ic">${svg}${count}</span><span>${SHORT[k]}</span></a>`;
    }).join('') + `<button type="button" class="${onMore ? 'on' : ''}" data-more aria-label="More modules"><span class="m-ic">${MORE}</span><span>More</span></button>`;
    $('[data-more]', bar).addEventListener('click', openMenu);
    // The green pill slides to the active tab.
    const on = $('.on', bar);
    if (on) { bar.style.setProperty('--x', `${on.offsetLeft + on.offsetWidth / 2}px`); bar.classList.add('m-ready'); }
  };
  // The drawer's rows get their place in line, so they can slide in one after another.
  const stagger = () => [...$('#nav').children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 24)));
  new MutationObserver(() => { draw(); stagger(); }).observe($('#nav'), { childList: true });
  stagger();
  addEventListener('hashchange', draw);
  draw();
  return bar;
}

/* ---------- Scrolling: the tab bar steps aside going down, back going up; a back-to-top button ---------- */
function scrolling(view, bar) {
  const up = document.createElement('button');
  up.type = 'button';
  up.className = 'm-up';
  up.setAttribute('aria-label', 'Back to top');
  up.innerHTML = UP;
  ($('#app') || document.body).append(up);
  up.addEventListener('click', () => view.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  let last = 0;
  view.addEventListener('scroll', () => {
    const y = view.scrollTop;
    if (Math.abs(y - last) > 6) { bar.classList.toggle('m-away', y > last && y > 120); last = y; }
    up.classList.toggle('on', y > 700);
    $('.top').classList.toggle('m-scrolled', y > 4);
  }, { passive: true });
  addEventListener('hashchange', () => { bar.classList.remove('m-away'); last = 0; });
}

/* ---------- Drawer gestures: swipe in from the left edge to open, swipe left to close ---------- */
function gestures() {
  let x0 = null, y0 = 0, from = '';
  addEventListener('touchstart', (e) => {
    if (!SMALL.matches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const open = $('#nav').classList.contains('open');
    if (!open && t.clientX > 24) return;
    x0 = t.clientX; y0 = t.clientY; from = open ? 'open' : 'edge';
  }, { passive: true });
  addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - x0, dy = Math.abs(t.clientY - y0);
    if (dy < 60) { if (from === 'edge' && dx > 60) openMenu(); if (from === 'open' && dx < -60) closeMenu(); }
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

/** Wire once, after the shell is on the page. */export function mobileLayer() {
  const view = $('#view');
  if (!view) return;
  appBar(view);
  const bar = tabBar();
  scrolling(view, bar);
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
