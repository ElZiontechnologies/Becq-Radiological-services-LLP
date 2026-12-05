// App shell: sign-in, navigation and page routing.
import { api } from './api.js';
import { currentUser, showSignIn } from './auth.js';
import { $, esc, ROLE_LABELS } from './ui.js';
import { renderReports } from './reports/list.js';
import { renderQaTesting } from './reports/qa.js';
import { renderReportForm } from './reports/form.js';
import { renderReportDocument } from './reports/document.js';

const ICON = {
  'dashboard': '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  'client-dashboard': '<path d="M3 21V8l6-4 6 4v13"/><path d="M15 21V11h6v10"/><path d="M7 10h4M7 14h4M7 18h4"/>',
  'equipment-register': '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><circle cx="12" cy="10" r="3"/>',
  'service': '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  'client-feedback': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
  'scheduler': '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  'password-management': '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.5"/>',
  'compliance': '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  'qa': '<path d="M9 3h6M10 3v6.5L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.5V3"/><path d="M7.5 15h9"/>',
  'reports': '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 17v-3M12 17v-5M16 17v-2"/>',
  'accounts': '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  'staff-management': '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  'settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};

const ROUTES = [
  ['grp', 'Overview'], ['dashboard', 'Dashboard'], ['client-dashboard', 'Client Dashboard'],
  ['grp', 'Operations'], ['equipment-register', 'Equipment Register'], ['service', 'Service'], ['client-feedback', 'Client Feedback'], ['scheduler', 'Scheduler'],
  ['grp', 'Security & Compliance'], ['password-management', 'Password Management'], ['compliance', 'Compliance'],
  ['grp', 'QA & Reports'], ['qa', 'QA Testing'], ['reports', 'Reports'],
  ['grp', 'Administration'], ['accounts', 'Accounts'], ['staff-management', 'Staff Management'], ['settings', 'Settings']
];

let ME = null;

/** #reports/issued → ['reports', 'issued']; #report/12/print → ['report', '12', 'print'] */
const routeParts = () => location.hash.slice(1).split('/').map(decodeURIComponent);

function currentModule() {
  const [first] = routeParts();
  // A test being entered belongs to QA Testing; a printed report to Reports.
  if (first === 'report') return routeParts()[2] === 'print' ? 'reports' : 'qa';
  return ROUTES.some((r) => r[0] === first) ? first : 'dashboard';
}

function renderNav(cur) {
  $('#nav').innerHTML =
    '<div class="logo"><img class="mark" src="/images/logo-mark.png" alt=""><div>BECQ QA Manager<small>Becq Radiological Service</small></div></div>' +
    ROUTES.map(([k, l]) => k === 'grp'
      ? `<div class="grp">${esc(l)}</div>`
      : `<a href="#${k}" class="${k === cur ? 'on' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>${esc(l)}</a>`
    ).join('') +
    `<div class="foot"><div class="av">${esc((ME.name || '?')[0])}</div><div class="t"><b>${esc(ME.name)}</b><span>${esc(ROLE_LABELS[ME.role] || ME.role)}</span></div></div>`;
}

function render() {
  const mod = currentModule();
  const label = ROUTES.find((r) => r[0] === mod)[1];
  renderNav(mod);
  $('#title').textContent = label;
  document.title = label + ' · BECQ QA Manager';
  const view = $('#view');
  view.scrollTop = 0;
  closeMenu();

  const [first, id, sub] = routeParts();
  if (first === 'report' && id) {
    (sub === 'print' ? renderReportDocument : renderReportForm)(view, ME, Number(id));
  } else if (mod === 'qa') {
    renderQaTesting(view, ME, id);
  } else if (mod === 'reports') {
    renderReports(view, ME, id);
  } else {
    view.innerHTML = `<div class="ph"><h2>${esc(label)}</h2></div>`;
  }
}

function closeMenu() { $('#nav').classList.remove('open'); $('#scrim').classList.remove('on'); }
$('#menuBtn').addEventListener('click', () => { $('#nav').classList.add('open'); $('#scrim').classList.add('on'); });
$('#scrim').addEventListener('click', closeMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('hashchange', () => { if (ME) render(); });

function enter(user) {
  ME = user;
  $('#login').style.display = 'none';
  $('#app').style.display = 'block';
  render();
}

$('#logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* signed out locally anyway */ }
  ME = null;
  showSignIn(enter);
});

// If the session expired while the tab was in the background, return to sign in.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && ME && !(await currentUser())) {
    ME = null;
    showSignIn(enter, 'Your session has ended. Sign in again.');
  }
});

currentUser().then((user) => (user ? enter(user) : showSignIn(enter)));
