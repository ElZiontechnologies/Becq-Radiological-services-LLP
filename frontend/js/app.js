<<<<<<< HEAD
import { renderCompliance } from './compliance/index.js';
=======
import { $, QA_READY, api, closeModal, comingSoon, esc, icon, labelTables, onSessionEnded, setUser } from './core.js';
import { closeHover, hoverCards } from './hover.js';
import { closePalette, openPalette } from './palette.js';
import { loadScanBase } from './qr.js';
import { clientHover, clientsPage } from './views/clients.js';
import { equipmentPage } from './views/equipment.js';
import { servicePage } from './views/service.js';
>>>>>>> ad0225c (Merge pull request #2 from ElZiontechnologies/ferature/sureyy)

(function () {
  'use strict';

  const ROLE_LABELS = { ADMIN: 'Administrator', ENGINEER: 'QA Engineer', ACCOUNTS: 'Accounts', VIEWER: 'Viewer' };

  const ICON = {
    'dashboard': '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    'client-dashboard': '<path d="M3 21V8l6-4 6 4v13"/><path d="M15 21V11h6v10"/><path d="M7 10h4M7 14h4M7 18h4"/>',
    'equipment-register': '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><circle cx="12" cy="10" r="3"/>',
    'service': '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    'client-feedback': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
    'scheduler': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    'password-management': '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.5"/>',
    'compliance': '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    'accounts': '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
    'staff-management': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
  };

  const ROUTES = [
    ['grp', 'Overview'], ['dashboard', 'Dashboard'], ['client-dashboard', 'Client Dashboard'],
    ['grp', 'Operations'], ['equipment-register', 'Equipment Register'], ['service', 'Service'], ['client-feedback', 'Client Feedback'], ['scheduler', 'Scheduler'],
    ['grp', 'Security & Compliance'], ['password-management', 'Password Management'], ['compliance', 'Compliance'],
    ['grp', 'Administration'], ['accounts', 'Accounts'], ['staff-management', 'Staff Management'], ['settings', 'Settings']
  ];

<<<<<<< HEAD
  const COMPLIANCE_SUBS = [['aerb', 'AERB'], ['nabl', 'NABL'], ['nabh', 'NABH'], ['instruments', 'Instruments & Calibration']];
=======
  /** Pages that exist. Every other route shows its title only until its module is built. */
  const PAGES = new Map([['client-dashboard', clientsPage], ['equipment-register', equipmentPage], ['service', servicePage]]);

  /** Routes other modules link to that are not in the sidebar yet. Maps, so "#constructor" is not a route. */
  const PENDING = new Map(QA_READY ? [] : [['qa-reports', 'QA & Reports']]);

>>>>>>> ad0225c (Merge pull request #2 from ElZiontechnologies/ferature/sureyy)
  let ME = null;

  /* ---------- Navigation ---------- */
<<<<<<< HEAD
  const route = () => { const h = location.hash.slice(1).split('/')[0]; return ROUTES.some((r) => r[0] === h) ? h : 'dashboard'; };
  const subRoute = () => { const h = location.hash.slice(1).split('/')[1]; return COMPLIANCE_SUBS.some((x) => x[0] === h) ? h : 'aerb'; };
  const labelOf = (k) => ROUTES.find((r) => r[0] === k)[1];
=======
  /** "#key/params?query" */
  function route() {
    const [path, search = ''] = location.hash.slice(1).split('?');
    const [key, ...params] = path.split('/');
    const known = PENDING.has(key) || ROUTES.some((r) => r[0] === key && key !== 'grp');
    return known ? { key, params, query: new URLSearchParams(search) } : { key: 'dashboard', params: [], query: new URLSearchParams() };
  }
  const labelOf = (k) => PENDING.get(k) || ROUTES.find((r) => r[0] === k)[1];
>>>>>>> ad0225c (Merge pull request #2 from ElZiontechnologies/ferature/sureyy)

  function renderNav() {
    const cur = route().key;
    $('#nav').innerHTML =
      '<div class="logo"><img class="mark" src="/images/logo-mark.png" alt=""><div>BECQ QA Manager<small>Becq Radiological Service</small></div></div>' +
      ROUTES.map(([k, l]) => {
        if (k === 'grp') return `<div class="grp">${esc(l)}</div>`;
        const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
        if (k !== 'compliance') return `<a href="#${k}" class="${k === cur ? 'on' : ''}">${svg}${esc(l)}</a>`;
        // The list is open only while a Compliance page is showing; choosing any other module closes it
        const open = k === cur;
        return `<a href="#compliance/${subRoute()}" id="complianceLink" class="has-sub ${k === cur ? 'on' : ''}" aria-expanded="${open}">${svg}${esc(l)}` +
          '</a>' +
          (open ? '<div class="subnav">' + COMPLIANCE_SUBS.map(([sk, sl]) =>
            `<a href="#compliance/${sk}" class="${k === cur && sk === subRoute() ? 'on' : ''}">${esc(sl)}</a>`).join('') + '</div>' : '');
      }).join('') +
      `<div class="foot"><div class="av">${esc((ME.name || '?')[0])}</div><div class="t"><b>${esc(ME.name)}</b><span>${esc(ROLE_LABELS[ME.role] || ME.role)}</span></div></div>`;
  }

  function render() {
<<<<<<< HEAD
    const l = route() === 'compliance' ? 'Compliance / ' + COMPLIANCE_SUBS.find((x) => x[0] === subRoute())[1] : labelOf(route());
=======
    const to = route();
    const l = labelOf(to.key);
>>>>>>> ad0225c (Merge pull request #2 from ElZiontechnologies/ferature/sureyy)
    renderNav();
    $('#title').textContent = l;
    document.title = l + ' · BECQ QA Manager';
    const v = $('#view');
    v.scrollTop = 0;
<<<<<<< HEAD
    if (route() === 'compliance') renderCompliance(v, { api, esc, csrfToken, me: ME }, subRoute());
    else v.innerHTML = `<div class="ph"><h2>${esc(l)}</h2></div>`;
=======
>>>>>>> ad0225c (Merge pull request #2 from ElZiontechnologies/ferature/sureyy)
    closeMenu();
    closeModal();
    closePalette();
    // Each page draws into its own box, so a slow page can't draw over the one opened after it.
    const box = document.createElement('div');
    box.className = 'enter';
    v.replaceChildren(box);
    const page = PAGES.get(to.key);
    if (typeof page === 'function') page(box, to);
    else box.innerHTML = `<div class="ph"><h2>${esc(l)}</h2></div>` + (PENDING.has(to.key) ? comingSoon(l) : '');
  }

  function closeMenu() { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); }
  $('#menuBtn').addEventListener('click', () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); });
  $('#scrim').addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('hashchange', () => { if (ME) render(); });

  /* ---------- Shortcuts ---------- */
  $('#searchBtn').innerHTML = icon('search') + '<span class="search-label">Search</span><kbd>Ctrl K</kbd>';
  $('#searchBtn').addEventListener('click', openPalette);
  document.addEventListener('keydown', (e) => {
    if (!ME) return;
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
  hoverCards($('#view'), '[data-client-id]', clientHover);

  /* ---------- Auth ---------- */
  const setMe = (u) => { ME = u; setUser(u); };
  onSessionEnded(() => {
    if (!ME) return;
    setMe(null);
    showLogin('Your session has ended. Sign in again.');
  });
  const setError = (msg) => { $('#lerr').textContent = msg || ''; };

  function showApp() {
    $('#login').style.display = 'none';
    $('#app').style.display = 'block';
    render();
  }

  function showLogin(message) {
    $('#app').style.display = 'none';
    $('#login').style.display = 'grid';
    $('#lp').value = '';
    $('#view').replaceChildren();
    closeModal();
    closePalette();
    closeHover();
    setError(message);
    $('#lu').focus();
  }

  async function checkSession() {
    try {
      const r = await api('/api/auth/me');
      if (r.ok && r.data && r.data.user) { setMe(r.data.user); await loadScanBase(); return true; }
    } catch (_) { /* offline */ }
    setMe(null);
    return false;
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#lu').value.trim();
    const password = $('#lp').value;
    if (!username || !password) { setError('Enter your username and password'); return; }
    const btn = $('#loginBtn');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { username, password } });
      if (r.ok && r.data && r.data.user) {
        setMe(r.data.user);
        await loadScanBase();
        $('#lp').value = '';
        setError('');
        showApp();
      } else if (r.status === 400 || r.status === 401) {
        setError('Invalid username or password');
      } else {
        setError((r.data && r.data.error) || 'Could not sign in. Try again.');
      }
    } catch (_) {
      setError("Can't reach the server. Check your connection and try again.");
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  $('#logout').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* signed out locally anyway */ }
    setMe(null);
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
