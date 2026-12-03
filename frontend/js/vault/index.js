// Password Management (PRD section 10). No inline styles: the Content Security Policy only allows stylesheets.

import { api, busy, empty, esc, field, formValues, get, input, pageHead, post, skeleton, warning } from '../core.js';

export const NOT_CONFIGURED = 'Password Management is not configured on the server (VAULT_KEY).';

/** Whether this user sees Password Management at all; the server checks again on every request. */
export async function mayUseVault() {
  try { return (await get('/api/vault/state')).allowed; } catch { return false; }
}

export async function passwordsPage(box) {
  const title = pageHead('Password Management');
  box.innerHTML = title + skeleton(3);
  let state;
  try {
    state = await get('/api/vault/state');
  } catch (error) {
    box.innerHTML = title + empty(error.message);
    return;
  }
  if (!state.allowed) {
    box.innerHTML = title + empty('You do not have access to Password Management. Ask an Administrator.');
    return;
  }
  if (!state.available) {
    box.innerHTML = title + warning(NOT_CONFIGURED);
    return;
  }
  box.innerHTML = title + '<div class="vault-center"></div>';
  drawLocked(box.querySelector('.vault-center'), state);
}

/** A code is asked for every time the page is opened. */
function drawLocked(host, state, message = '') {
  host.innerHTML = `<section class="vault-card vault-lock"><h3>Vault is locked</h3>
    ${message ? `<p class="vault-sub">${esc(message)}</p>` : ''}
    <form class="form vault-open-form" novalidate>${field('code', '6-digit code', input('code', '', 'inputmode="numeric" autocomplete="off" maxlength="6"'), { required: true })}
    <button class="btn pri block">Open vault</button></form></section>`;
  const form = host.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy(form.querySelector('button'), async () => {
      await post('/api/vault/open', { code: formValues(form).code });
      drawOpen(host, state);
    }, form);
  });
}

/** Locks after the idle time, on the Lock button, and when the page is left. */
function drawOpen(host, state) {
  host.innerHTML = `<section class="vault-card vault-lock"><h3>Vault is open</h3>
    <button class="btn block" data-lock>Lock now</button></section>`;
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'];
  const wasIdle = 'Locked because it was idle.';
  let activeAt = Date.now();
  let toldAt = activeAt;
  const idle = () => Date.now() - activeAt >= state.idleMinutes * 60000;
  const close = (message) => {
    clearInterval(timer);
    events.forEach((name) => document.removeEventListener(name, active));
    window.removeEventListener('hashchange', leave);
    // Signing out empties the page; there is nothing left to lock or draw then.
    if (!host.isConnected) return;
    api('/api/vault/lock', { method: 'POST' }).catch(() => {});
    drawLocked(host, state, message);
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
  host.querySelector('[data-lock]').addEventListener('click', () => close());
}
