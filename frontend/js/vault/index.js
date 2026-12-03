// Password Management (PRD section 10). No inline styles: the Content Security Policy only allows stylesheets.

import { ApiError, api, busy, empty, esc, field, fmtTime, formValues, get, input, modal, pageHead, post, put, skeleton, toast, warning } from '../core.js';
import { qrSvg } from '../qr.js';

const API = '/api/vault/authenticator';
const PASSWORD_FIELD = field('password', 'Your login password', input('password', '', 'type="password" autocomplete="current-password" maxlength="128"'), { required: true, wide: true });

/** Whether this user sees Password Management at all; the server checks again on every request. */
export async function mayUseVault() {
  try { return (await get('/api/vault/state')).allowed; } catch { return false; }
}

export async function passwordsPage(box, me) {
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
  box.innerHTML = title +
    (state.available ? '' : warning('Password Management is not configured on the server (VAULT_KEY).')) +
    '<div data-vault></div><div data-authenticator></div><div data-access></div>';
  if (state.available) drawLocked(box.querySelector('[data-vault]'), state);
  if (me.role !== 'ADMIN') return;
  drawAuthenticator(box.querySelector('[data-authenticator]'));
  drawAccess(box.querySelector('[data-access]'));
}

/* ---------- The vault ---------- */

/** A code is asked for every time the page is opened. */
function drawLocked(host, state, message = '') {
  host.innerHTML = `<section class="vault-card"><h3>Vault is locked</h3>
    <p class="vault-sub">${esc(message || "Enter the 6-digit code from the Administrator's Google Authenticator.")}</p>
    <form class="form vault-open-form" novalidate>${field('code', 'Code', input('code', '', 'inputmode="numeric" autocomplete="off" maxlength="6"'), { required: true })}
    <button class="btn pri">Open vault</button></form></section>`;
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
  host.innerHTML = `<section class="vault-card"><h3>Vault is open</h3>
    <p class="vault-sub">It locks after ${esc(state.idleMinutes)} idle minutes or when you leave this page.</p>
    <p><button class="btn" data-lock>Lock now</button></p></section>`;
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'];
  const wasIdle = 'Locked because it was idle. Enter a new code.';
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

/* ---------- Administrator: who may open it ---------- */

async function revoke(path) {
  const r = await api(path, { method: 'DELETE' });
  if (!r.ok) throw new ApiError(r.status, r.data);
}

async function drawAccess(host) {
  let members;
  try {
    members = await get('/api/vault/access');
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  host.innerHTML = `<section class="vault-card"><h3>Vault access</h3>
    <p class="vault-sub">Ticked users see Password Management. They still need a code from an Administrator.</p>
    <ul class="vault-admins">${members.map((m) => `<li><span><b>${esc(m.name)}</b><small>${m.role === 'ADMIN' ? 'Administrator · always has access' : esc(m.role)}${m.lockedUntil ? ` · locked after wrong tries until ${esc(fmtTime(m.lockedUntil))}` : ''}</small></span>
      <input type="checkbox" aria-label="Vault access for ${esc(m.name)}" data-user="${m.id}"${m.allowed ? ' checked' : ''}${m.role === 'ADMIN' ? ' disabled' : ''}></li>`).join('')}</ul></section>`;
  host.querySelectorAll('[data-user]').forEach((tick) => tick.addEventListener('change', async () => {
    const path = `/api/vault/access/${tick.dataset.user}`;
    await busy(tick, () => (tick.checked ? put(path) : revoke(path)));
    drawAccess(host);
  }));
}

/* ---------- Administrator: Google Authenticator ---------- */

async function drawAuthenticator(host) {
  let status;
  try {
    status = await get(API);
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  const reload = () => drawAuthenticator(host);
  host.innerHTML = `<section class="vault-card"><h3>Google Authenticator</h3>
    <p class="vault-sub">The vault opens only with a 6-digit code from an Administrator's phone.</p>
    <ul class="vault-admins">${status.admins.map((a) => `<li><span><b>${esc(a.name)}</b><small>${a.setUp ? 'Set up' : 'Not set up'}</small></span>
      ${a.setUp ? `<button class="btn sm" data-reset="${a.id}">Reset</button>` : ''}</li>`).join('')}</ul>
    ${!status.setUp && status.available ? '<button class="btn pri" data-setup>Set up on my phone</button>' : ''}
    <div data-scan></div></section>`;

  const setup = host.querySelector('[data-setup]');
  if (setup) setup.addEventListener('click', () => modal({
    title: 'Set up Google Authenticator', body: PASSWORD_FIELD, submit: 'Continue',
    onSubmit: async (v) => { showScan(host, await post(`${API}/setup`, { password: v.password }), reload); setup.hidden = true; }
  }));

  host.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => {
    const admin = status.admins.find((a) => a.id === Number(b.dataset.reset));
    modal({
      title: `Reset Google Authenticator of ${admin.name}`, body: PASSWORD_FIELD, submit: 'Reset', danger: true,
      onSubmit: async (v) => {
        await post(`${API}/reset`, { adminId: admin.id, password: v.password });
        toast('Google Authenticator reset');
        reload();
      }
    });
  }));
}

/** The QR code is shown only here, once. It is gone as soon as the page is left or the code is accepted. */
function showScan(box, setup, done) {
  const host = box.querySelector('[data-scan]');
  host.innerHTML = `<div class="vault-scan"><div class="vault-qr">${qrSvg(setup.uri)}</div>
    <form class="form" novalidate><p>1. In Google Authenticator tap + and scan this code.</p>
    <p class="vault-sub">Can't scan? Enter this key: <code>${esc(setup.secret)}</code></p>
    <p>2. Enter the 6-digit code the app shows.</p>
    ${field('code', 'Code', input('code', '', 'inputmode="numeric" autocomplete="one-time-code" maxlength="6"'), { required: true })}
    <button class="btn pri">Activate</button></form></div>`;
  const form = host.querySelector('form');
  form.querySelector('input').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await busy(form.querySelector('button'), async () => {
      await post(`${API}/activate`, { code: formValues(form).code });
      toast('Google Authenticator is set up');
      done();
    }, form);
  });
}
