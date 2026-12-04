// Credential Manager (PRD section 10). No inline styles: the Content Security Policy only allows stylesheets.

import { ApiError, api, busy, closeModal, empty, esc, field, formValues, get, input, pageHead, post, skeleton, warning } from '../core.js';
import { showList } from './logins.js';

export const NOT_CONFIGURED = 'Credential Manager is not configured on the server (VAULT_KEY).';

/** Whether this user sees Credential Manager at all; the server checks again on every request. */
export async function mayUseVault() {
  try { return (await get('/api/vault/state')).allowed; } catch { return false; }
}

export async function del(path) {
  const r = await api(path, { method: 'DELETE' });
  if (!r.ok) throw new ApiError(r.status, r.data);
}

export async function passwordsPage(box, me) {
  const title = pageHead('Credential Manager');
  box.innerHTML = title + skeleton(3);
  let state;
  try {
    state = await get('/api/vault/state');
  } catch (error) {
    box.innerHTML = title + empty(error.message);
    return;
  }
  if (!state.allowed) {
    box.innerHTML = title + empty('You do not have access to Credential Manager. Ask an Administrator.');
    return;
  }
  if (!state.available) {
    box.innerHTML = title + warning(NOT_CONFIGURED);
    return;
  }
  // A reload or a closed tab can leave the vault open on the server; a code is asked for again, so lock it first.
  if (state.open) await lockVault();
  box.innerHTML = title + '<div></div>';
  drawLocked(box.lastElementChild, state, me);
}

const lockVault = () => api('/api/vault/lock', { method: 'POST' }).catch(() => {});

/** A code is asked for every time the page is opened. */
function drawLocked(host, state, me, message = '') {
  host.className = 'vault-center';
  host.innerHTML = `<section class="vault-card vault-lock"><h3>Vault is locked</h3>
    ${message ? `<p class="vault-sub">${esc(message)}</p>` : ''}
    <form class="form vault-open-form" novalidate>${field('code', '6-digit code', input('code', '', 'inputmode="numeric" autocomplete="off" maxlength="6"'), { required: true })}
    <button class="btn pri block">Open vault</button></form></section>`;
  const form = host.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy(form.querySelector('button'), async () => {
      await post('/api/vault/open', { code: formValues(form).code });
      drawOpen(host, state, me);
    }, form);
  });
}

/** Locks after the idle time, on the Lock button, and when the page is left. */
function drawOpen(host, state, me) {
  // The page was left while the code was being checked.
  if (!host.isConnected) { lockVault(); return; }
  host.className = '';
  host.innerHTML = '';
  const actions = host.parentElement.querySelector('.crm-ph .actions');
  actions.innerHTML = '<button class="btn" data-lock>Lock now</button>';
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'];
  const wasIdle = 'Locked because it was idle.';
  let activeAt = Date.now();
  let toldAt = activeAt;
  const idle = () => Date.now() - activeAt >= state.idleMinutes * 60000;
  const close = (message) => {
    clearInterval(timer);
    events.forEach((name) => document.removeEventListener(name, active));
    window.removeEventListener('hashchange', leave);
    // Lock first: when the page is left, it has already been replaced by the time this runs.
    lockVault();
    if (!host.isConnected) return;
    closeModal();
    actions.innerHTML = '';
    drawLocked(host, state, me, message);
  };
  // The time is checked before the activity counts, so waking a sleeping computer does not keep the vault open.
  const active = () => { if (idle()) close(wasIdle); else activeAt = Date.now(); };
  const leave = () => close();
  const timer = setInterval(async () => {
    if (!host.isConnected || idle()) { close(wasIdle); return; }
    if (activeAt > toldAt && Date.now() - toldAt >= 60000) {
      toldAt = Date.now();
      const r = await api('/api/vault/touch', { method: 'POST' }).catch(() => null);
      if (r && !r.ok) close((r.data && r.data.error) || 'The vault is locked.');
    }
  }, 10000);
  events.forEach((name) => document.addEventListener(name, active));
  window.addEventListener('hashchange', leave);
  actions.querySelector('[data-lock]').addEventListener('click', () => close());
  // Every request in the open vault goes through this, so a vault the server has locked is cleared from the screen.
  const guard = async (request) => {
    try {
      return await request;
    } catch (error) {
      if (error.status === 423) close(error.message);
      throw error;
    }
  };
  showList(host, { guard, canEdit: me.role === 'ADMIN' });
}
