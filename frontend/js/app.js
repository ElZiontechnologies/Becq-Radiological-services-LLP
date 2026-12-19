import { $, addPages, api, closeModal, comingSoon, esc, get, labelTables, onSessionEnded, pageHead, setUser, setPermissions } from './core.js';
import { closePalette, openPalette } from './palette.js';
import { setScanBase } from './qr.js';
import { flyMarkHome, startLoginScene } from './login-scene.js';
import { clientsPage } from './views/clients.js';
import { equipmentPage } from './views/equipment.js';
import { accountsPage } from './views/accounts.js';
import { schedulerPage } from './views/scheduler.js';
import { servicePage } from './views/service.js';
import { srfPage } from './views/srf.js';
import { feedbackPage } from './views/feedback.js';
import { dashboardPage } from './views/dashboard.js';
import { markListPage, tidyTables } from './list-fx.js';
import { dateFields } from './datefield.js';
import { inputRules } from './input-rules.js';
import { selectPop } from './select-pop.js';
import { mobileLayer } from './mobile.js';
import { comboLists } from './combo.js';
import { alignTables } from './table-align.js';
import { fitTables } from './table-fit.js';
import { scrubber } from './scrubber.js';
import { motion } from './motion.js';
import '../css/nav.css';
import { themeButton, toggleTheme } from './theme-mode.js';
import { spotlightFilters } from './spotlight.js';
import { renderCompliance } from './compliance/index.js';
import { passwordsPage } from './vault/index.js';
import { settingsPage } from './settings/index.js';
import { staffPage } from './staff/index.js';
import { approvalsPage } from './views/approvals.js';
import { qaTestingPage, reportPage, reportsPage } from './reports/index.js';

(function () {
  'use strict';

  const ROLE_LABELS = { ADMIN: 'Administrator', ENGINEER: 'QA Engineer', REPORT_STAFF: 'Office / Report Staff', ACCOUNTS: 'Accounts', VIEWER: 'Viewer' };

  const ICON = {
    'dashboard': '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    'client-dashboard': '<path d="M3 21V8l6-4 6 4v13"/><path d="M15 21V11h6v10"/><path d="M7 10h4M7 14h4M7 18h4"/>',
    'equipment-register': '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><circle cx="12" cy="10" r="3"/>',
    'service': '<path d="M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8l5 5v3"/><path d="M14 3v5h5M8 9h3M8 13h5M8 17h2"/><circle cx="17.5" cy="16.5" r="3"/><path d="m16 19.2-.8 2.8 2.3-1 2.3 1-.8-2.8"/>',
    'client-feedback': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
    'srf': '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
    'scheduler': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    'credential-manager': '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.5"/>',
    'compliance': '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    'qa': '<path d="M9 3h6M10 3v6.5L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.5V3"/><path d="M7.5 15h9"/>',
    'reports': '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 17v-3M12 17v-5M16 17v-2"/>',
    'accounts': '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
    'approvals': '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
    'staff-management': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };

  const ROUTES = [
    ['grp', 'Overview'], ['dashboard', 'Dashboard'],
    ['grp', 'Operations'], ['client-dashboard', 'Client Dashboard'], ['equipment-register', 'Equipment Register'], ['srf', 'Service Request'], ['client-feedback', 'Client Feedback'],
    ['grp', 'QA & Reports'], ['qa', 'QA Testing'], ['reports', 'Reports'], ['service', 'ULR'], ['scheduler', 'Scheduler'],
    ['grp', 'Security & Compliance'], ['credential-manager', 'Credential Manager'], ['compliance', 'Compliance'],
    ['grp', 'Administration'], ['accounts', 'Accounts'], ['staff-management', 'Staff Management'], ['approvals', 'Approvals'], ['settings', 'Settings']
  ];

  /** Pages that exist. Every other route shows its title only until its module is built. */
  const PAGES = new Map([['dashboard', (box) => dashboardPage(box, ME)], ['client-dashboard', clientsPage], ['equipment-register', equipmentPage], ['service', servicePage], ['scheduler', schedulerPage], ['srf', srfPage], ['client-feedback', feedbackPage], ['accounts', accountsPage],
    ['credential-manager', (box) => passwordsPage(box, ME)], ['settings', (box, to) => settingsPage(box, ME, to)], ['approvals', (box, to) => approvalsPage(box, ME, to)], ['staff-management', (box, to) => staffPage(box, ME, to)],
    ['compliance', (box, to) => renderCompliance(box, { api, esc, me: ME }, complianceSub(to))],
    ['qa', (box, to) => qaTestingPage(box, to, ME)], ['reports', (box, to) => reportsPage(box, to, ME)],
    ['report', (box, to) => reportPage(box, to, ME)], ['qa-reports', (box, to) => reportsPage(box, to, ME)]]);
  addPages([...PAGES.keys()]);

  /** Compliance sections, listed directly under Security & Compliance in the sidebar. */
  const COMPLIANCE_SUBS = [['aerb', 'AERB'], ['instruments', 'NABL']];
  // Returns the key from the list above, never the text typed in the address.
  const complianceSub = (to) => (COMPLIANCE_SUBS.find((x) => x[0] === to.params[0]) || COMPLIANCE_SUBS[0])[0];

  /** Routes other modules link to that are not in the sidebar yet. Maps, so "#constructor" is not a route. */
  const PENDING = new Map([['qa-reports', 'QA & Reports'], ['report', 'QA Testing']]);

  let ME = null;
  let vaultAllowed = false;
  /** Modules the signed-in user's role may view (from /api/settings/me). Dashboard and Staff Management are always open. */
  let myModules = new Set();
  /** Work assigned to the signed-in user and not started yet. */
  let newWork = 0;
  let countedAt = 0;
  let wasOnStaff = false;
  // The sidebar's number is asked for at most once a minute, not on every page; on the way into and out of
  // Staff Management, where work is started and finished, it is asked for again.
  const refreshNewWork = () => {
    const onStaff = route().key === 'staff-management';
    if (!onStaff && !wasOnStaff && Date.now() - countedAt < 60_000) return;
    wasOnStaff = onStaff;
    countedAt = Date.now();
    get('/api/staff/my-work/count').then((r) => {
      if (r.open !== newWork) { newWork = r.open; if (ME) renderNav(); }
    }).catch(() => {});
  };
  /** Approvals waiting for an administrator: a number beside Approvals, asked at most once a minute (always on that page). */
  let waiting = 0;
  let waitingAt = 0;
  const refreshWaiting = () => {
    if (!ME || ME.role !== 'ADMIN') return;
    if (route().key !== 'approvals' && Date.now() - waitingAt < 60_000) return;
    waitingAt = Date.now();
    get('/api/approvals/count').then((r) => {
      if (r.pending !== waiting) { waiting = r.pending; renderNav(); }
    }).catch(() => {});
  };
  const ALWAYS_OPEN = new Set(['dashboard', 'staff-management']);
  // Pages reached from a module rather than the sidebar.
  const PAGE_MODULES = { report: ['qa', 'reports'], 'qa-reports': ['reports'] };
  const allowed = (k) => ALWAYS_OPEN.has(k) || (k === 'settings' || k === 'approvals' ? ME.role === 'ADMIN' : (PAGE_MODULES[k] || [k]).some((m) => myModules.has(m)));

  /* ---------- Navigation ---------- */
  /** "#key/params?query" */
  /** A machine's QR code: "#equipment-register/{id}/scan". It shows only that machine's issued reports. */
  const isScan = (key, params) => key === 'equipment-register' && params.length === 2 && params[1] === 'scan';

  function route() {
    const [path, search = ''] = location.hash.slice(1).split('?');
    const [key, ...params] = path.split('/');
    // Issued reports are open to every signed-in role, so a QR code opens for any staff member, even one who cannot
    // open the Equipment Register itself (the server decides what the page may show).
    const known = (PENDING.has(key) || ROUTES.some((r) => r[0] === key && key !== 'grp')) && (!ME || allowed(key) || isScan(key, params));
    return known ? { key, params, query: new URLSearchParams(search) } : { key: 'dashboard', params: [], query: new URLSearchParams() };
  }
  const labelOf = (k) => PENDING.get(k) || ROUTES.find((r) => r[0] === k)[1];

  function renderNav() {
    const cur = route().key;
    // Labels sit in .lbl so the collapsed rail (css/nav.css) can fade them while the icons stay put.
    $('#nav').innerHTML =
      '<div class="logo"><img class="mark" src="/images/logo-mark.png" alt=""><div class="lbl">BECQ Radiological Service Provider LLP</div>' +
      `<button type="button" class="nav-pin" aria-pressed="${navPinned}" title="${navPinned ? 'Let the sidebar fold away' : 'Keep the sidebar open'}" aria-label="Keep the sidebar open">` +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></svg></button></div>' +
      // Modules this user may not open are left out, and so is a heading with nothing under it.
      ROUTES.filter(([k]) => k === 'grp' || allowed(k)).filter((r, i, all) => r[0] !== 'grp' || (all[i + 1] && all[i + 1][0] !== 'grp')).map(([k, l]) => {
        if (k === 'grp') return `<div class="grp"><span class="lbl">${esc(l)}</span></div>`;
        if (k === 'credential-manager' && !vaultAllowed) return '';
        const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
        // New work waiting for the signed-in user shows as a number beside Staff Management.
        const count = k === 'approvals' && waiting ? `<span class="nav-count" title="${waiting} waiting for you to decide">${waiting}</span>`
          : k === 'staff-management' && newWork ? `<span class="nav-count" title="${newWork} new piece${newWork === 1 ? '' : 's'} of work for you">${newWork}</span>` : '';
        if (k !== 'compliance') return `<a href="#${k}" class="${k === cur ? 'on' : ''}">${svg}<span class="lbl">${esc(l)}</span>${count}</a>`;
        // No Compliance row of its own: AERB and NABL sit directly under Security & Compliance.
        const sub = complianceSub(route());
        return COMPLIANCE_SUBS.map(([sk, sl]) =>
          `<a href="#compliance/${sk}" class="${k === cur && sk === sub ? 'on' : ''}">${svg}<span class="lbl">${esc(sl)}</span></a>`).join('');
      }).join('') +
      // Light / dark and Sign out are the icons at the right end of the signed-in user's card.
      `<div class="foot"><div class="av">${esc((ME.name || '?')[0])}</div><div class="t"><b>${esc(ME.name)}</b><span>${esc(ROLE_LABELS[ME.role] || ME.role)}</span></div>` +
      themeButton() +
      '<button type="button" class="foot-out" id="logout" title="Sign out" aria-label="Sign out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/></svg></button></div>';
  }

  function render() {
    refreshNewWork();
    refreshWaiting();
    const to = route();
    const l = to.key === 'compliance' ? COMPLIANCE_SUBS.find((x) => x[0] === complianceSub(to))[1] : labelOf(to.key);
    // A QR page shows the reports and nothing else: no sidebar, no top bar (css/machine-reports.css).
    const scan = isScan(to.key, to.params);
    document.documentElement.classList.toggle('scan-only', scan);
    renderNav();
    // On a short window the sidebar scrolls under the user's card: bring the current page's row into view.
    const onRow = $('#nav a.on');
    if (onRow && $('#nav').scrollHeight > $('#nav').clientHeight) onRow.scrollIntoView({ block: 'nearest' });
    document.title = (scan ? 'QA reports' : l) + ' · BECQ QA Manager';
    const v = $('#view');
    v.scrollTop = 0;
    closeMenu();
    closeModal();
    closePalette();
    // Each page draws into its own box, so a slow page can't draw over the one opened after it.
    const box = document.createElement('div');
    box.className = 'enter';
    markListPage(v, to.key);
    v.replaceChildren(box);
    const page = PAGES.get(to.key);
    if (typeof page === 'function') page(box, to);
    else box.innerHTML = pageHead(esc(l)) + (PENDING.has(to.key) ? comingSoon(l) : '');
  }

  /* On a laptop the sidebar rests as an icon rail and opens while the pointer is over it; pinned, it stays open.
     Phones keep the slide-in drawer below. */
  const NAV_PIN = 'crm-nav-pinned';
  let navPinned = localStorage.getItem(NAV_PIN) === '1';
  const navEl = $('#nav');
  const setPinned = (on) => {
    navPinned = on;
    localStorage.setItem(NAV_PIN, on ? '1' : '0');
    navEl.parentElement.classList.toggle('nav-pinned', on);
    const pin = $('.nav-pin', navEl);
    if (pin) {
      pin.setAttribute('aria-pressed', String(on));
      pin.title = on ? 'Let the sidebar fold away' : 'Keep the sidebar open';
    }
  };
  setPinned(navPinned);
  let peekTimer;
  navEl.addEventListener('mouseenter', () => { clearTimeout(peekTimer); peekTimer = setTimeout(() => navEl.classList.add('peek'), 90); });
  navEl.addEventListener('mouseleave', () => { clearTimeout(peekTimer); navEl.classList.remove('peek'); });
  navEl.addEventListener('click', (e) => { if (e.target.closest('.nav-pin')) setPinned(!navPinned); });

  function closeMenu() { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); }
  $('#menuBtn').addEventListener('click', () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); });
  $('#scrim').addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('hashchange', () => { if (ME) render(); });

  /* ---------- Shortcuts ---------- */
  document.addEventListener('keydown', (e) => {
    if (!ME || document.documentElement.classList.contains('scan-only')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea, #modal, #palette')) return;
    // A page marks its search box with data-search and its "new" link with data-new.
    const target = e.key === '/' ? $('#view [data-search]') : e.key.toLowerCase() === 'n' ? $('#view [data-new]') : null;
    if (!target) return;
    e.preventDefault();
    if (e.key === '/') target.focus();
    else target.click();
  });
  labelTables($('#view'));
  motion($('#view'));
  tidyTables($('#view'));
  scrubber($('#view'));
  dateFields(document.body);
  inputRules();
  selectPop();
  comboLists();
  alignTables();
  fitTables();
  spotlightFilters($('#view'));
  mobileLayer();

  /* ---------- Auth ---------- */
  // Someone else signing in starts with their own number of new work, not the last person's.
  const setMe = (u) => { ME = u; countedAt = 0; newWork = 0; setUser(u); };
  onSessionEnded(() => {
    if (!ME) return;
    setMe(null);
    showLogin('Your session has ended. Sign in again.');
  });
  /** What the pages need to know once someone is signed in. */
  async function loadForUser() {
    const mine = await get('/api/settings/me').catch(() => ({ permissions: {} }));
    vaultAllowed = Boolean(mine.vaultAllowed);
    setScanBase(mine.publicBaseUrl);
    setPermissions(mine.permissions);
    // A module shows when the role may view it.
    myModules = new Set(Object.entries(mine.permissions || {}).filter(([, actions]) => actions.includes('VIEW')).map(([key]) => key));
  }
  const setError = (msg) => { $('#lerr').textContent = msg || ''; };

  function showApp() {
    $('#login').style.display = 'none';
    $('#app').style.display = 'block';
    render();
  }

  function showLogin(message) {
    $('#app').style.display = 'none';
    $('#login').style.display = 'grid';
    // The tab no longer names the page that was open (Client Dashboard …): it is the sign-in page now.
    document.title = 'Sign in · BECQ QA Manager';
    $('#lp').value = '';
    $('#lp').type = 'password';
    $('#lpShow').setAttribute('aria-pressed', 'false');
    $('#lcaps').hidden = true;
    $('#view').replaceChildren();
    closeModal();
    closePalette();
    setError(message);
    $('#greet').textContent = greeting();
    startLoginScene();
    $('#lu').focus();
  }

  /** "Good morning" and so on, by the time in India. */
  function greeting() {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  }

  /** The form shakes once when the sign in is refused. */
  function shake() {
    const form = $('#loginForm');
    form.classList.remove('shake');
    void form.offsetWidth; // restart the animation
    form.classList.add('shake');
  }

  $('#lpShow').addEventListener('click', (e) => {
    const box = $('#lp');
    const show = box.type === 'password';
    box.type = show ? 'text' : 'password';
    e.currentTarget.setAttribute('aria-pressed', String(show));
    e.currentTarget.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    e.currentTarget.title = show ? 'Hide password' : 'Show password';
    box.focus();
  });
  // Caps Lock is told while typing in either box.
  ['#lu', '#lp'].forEach((id) => ['keydown', 'keyup'].forEach((type) => $(id).addEventListener(type, (e) => {
    if (e.getModifierState) $('#lcaps').hidden = !e.getModifierState('CapsLock');
  })));

  async function checkSession() {
    try {
      const r = await api('/api/auth/me');
      if (r.ok && r.data && r.data.user) { setMe(r.data.user); await loadForUser(); return true; }
    } catch (_) { /* offline */ }
    setMe(null);
    return false;
  }

  // No Google sign-in on the server yet: say so instead of doing nothing.
  $('#googleBtn').addEventListener('click', () => setError('Google sign-in is coming soon. Use your username and password for now.'));

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#lu').value.trim();
    const password = $('#lp').value;
    if (!username || !password) { setError('Enter your username and password'); shake(); return; }
    const btn = $('#loginBtn');
    btn.disabled = true;
    btn.classList.add('busy');
    $('#loginLabel').textContent = 'Signing in…';
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { username, password } });
      if (r.ok && r.data && r.data.user) {
        setMe(r.data.user);
        await loadForUser();
        $('#lp').value = '';
        setError('');
        // The card's watermark flies over to the Dashboard's greeting card as the app opens.
        flyMarkHome(showApp);
      } else if (r.status === 400 || r.status === 401) {
        setError('Invalid username or password');
        shake();
      } else {
        setError((r.data && r.data.error) || 'Could not sign in. Try again.');
        shake();
      }
    } catch (_) {
      setError("Can't reach the server. Check your connection and try again.");
    } finally {
      btn.disabled = false;
      btn.classList.remove('busy');
      $('#loginLabel').textContent = 'Sign in';
    }
  });

  // The sidebar is drawn again on every page, so the click is caught on the sidebar itself.
  $('#nav').addEventListener('click', async (e) => {
    const flip = e.target.closest('#themeToggle');
    if (flip) {
      toggleTheme();
      // Redraw the card so the icon and its label match the new theme; keep keyboard focus on the button.
      renderNav();
      $('#themeToggle').focus();
      return;
    }
    if (!e.target.closest('#logout')) return;
    e.preventDefault();
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* signed out locally anyway */ }
    setMe(null);
    // Signing out forgets the page: the next sign in (maybe someone else) starts on the Dashboard. replaceState does not
    // fire hashchange, so nothing is drawn behind the sign-in page. (A session that only timed out keeps its page.)
    history.replaceState(null, '', location.pathname + location.search);
    showLogin();
  });

  // If the session expired while the tab was in the background, return to sign in.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && ME && !(await checkSession())) {
      showLogin('Your session has ended. Sign in again.');
    }
  });

  checkSession().then((ok) => (ok ? showApp() : showLogin()));
})();
