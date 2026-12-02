import { renderCompliance } from './compliance/index.js';

(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

  const COMPLIANCE_SUBS = [['aerb', 'AERB'], ['nabl', 'NABL'], ['nabh', 'NABH'], ['instruments', 'Instruments & Calibration']];
  let complianceOpen = true;
  let ME = null;

  /* ---------- API ---------- */
  const readCookie = (name) => {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
    return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
  };

  async function csrfToken() {
    let token = readCookie('XSRF-TOKEN');
    if (!token) {
      const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (res.ok) token = (await res.json()).token;
    }
    return token;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-XSRF-TOKEN'] = await csrfToken();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch (_) { /* empty body */ }
    return { ok: res.ok, status: res.status, data };
  }

  /* ---------- Navigation ---------- */
  const route = () => { const h = location.hash.slice(1).split('/')[0]; return ROUTES.some((r) => r[0] === h) ? h : 'dashboard'; };
  const subRoute = () => { const h = location.hash.slice(1).split('/')[1]; return COMPLIANCE_SUBS.some((x) => x[0] === h) ? h : 'aerb'; };
  const labelOf = (k) => ROUTES.find((r) => r[0] === k)[1];

  function renderNav() {
    const cur = route();
    $('#nav').innerHTML =
      '<div class="logo"><img class="mark" src="/images/logo-mark.png" alt=""><div>BECQ QA Manager<small>Becq Radiological Service</small></div></div>' +
      ROUTES.map(([k, l]) => {
        if (k === 'grp') return `<div class="grp">${esc(l)}</div>`;
        const svg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;
        if (k !== 'compliance') return `<a href="#${k}" class="${k === cur ? 'on' : ''}">${svg}${esc(l)}</a>`;
        const open = complianceOpen;
        return `<a href="#compliance/${subRoute()}" id="complianceLink" class="has-sub ${k === cur ? 'on' : ''}" aria-expanded="${open}">${svg}${esc(l)}` +
          `<svg class="chev${open ? ' open' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></a>` +
          (open ? '<div class="subnav">' + COMPLIANCE_SUBS.map(([sk, sl]) =>
            `<a href="#compliance/${sk}" class="${k === cur && sk === subRoute() ? 'on' : ''}">${esc(sl)}</a>`).join('') + '</div>' : '');
      }).join('') +
      `<div class="foot"><div class="av">${esc((ME.name || '?')[0])}</div><div class="t"><b>${esc(ME.name)}</b><span>${esc(ROLE_LABELS[ME.role] || ME.role)}</span></div></div>`;
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('#complianceLink');
    if (!link || !ME) return;
    // Clicking Compliance while already on it folds or unfolds the list instead of reloading the page
    if (route() === 'compliance') { e.preventDefault(); complianceOpen = !complianceOpen; renderNav(); }
    else complianceOpen = true;
  });

  function render() {
    const l = route() === 'compliance' ? 'Compliance / ' + COMPLIANCE_SUBS.find((x) => x[0] === subRoute())[1] : labelOf(route());
    renderNav();
    $('#title').textContent = l;
    document.title = l + ' · BECQ QA Manager';
    const v = $('#view');
    v.scrollTop = 0;
    if (route() === 'compliance') renderCompliance(v, { api, esc, csrfToken, me: ME }, subRoute());
    else v.innerHTML = `<div class="ph"><h2>${esc(l)}</h2></div>`;
    closeMenu();
  }

  function closeMenu() { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); }
  $('#menuBtn').addEventListener('click', () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); });
  $('#scrim').addEventListener('click', closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('hashchange', () => { if (ME) render(); });

  /* ---------- Auth ---------- */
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
    setError(message);
    $('#lu').focus();
  }

  async function checkSession() {
    try {
      const r = await api('/api/auth/me');
      if (r.ok && r.data && r.data.user) { ME = r.data.user; return true; }
    } catch (_) { /* offline */ }
    ME = null;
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
        ME = r.data.user;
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
    ME = null;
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
