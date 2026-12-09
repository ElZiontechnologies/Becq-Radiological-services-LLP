// The Credential Manager part of the Settings page, for Administrators.

import { busy, comingSoon, empty, esc, field, fmtTime, formValues, get, input, modal, pageHead, post, put, toast, warning } from '../core.js';
import { qrSvg } from '../qr.js';
import { NOT_CONFIGURED, del } from './index.js';

const API = '/api/vault/authenticator';
const PASSWORD_FIELD = field('password', 'Your login password', input('password', '', 'type="password" autocomplete="current-password" maxlength="128"'), { required: true, wide: true });
// Read from the input itself: formValues trims, and the sign-in password is checked exactly as typed.
const typedPassword = () => document.querySelector('#f-password').value;

export function settingsPage(box, me) {
  if (me.role !== 'ADMIN') {
    box.innerHTML = pageHead('Settings') + comingSoon('Settings');
    return;
  }
  box.innerHTML = pageHead('Settings') + '<div data-authenticator></div><div data-access></div>';
  drawAuthenticator(box.querySelector('[data-authenticator]'));
  drawAccess(box.querySelector('[data-access]'));
}

/* ---------- Google Authenticator ---------- */

export async function drawAuthenticator(host) {
  let status;
  try {
    status = await get(API);
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  const reload = () => drawAuthenticator(host);
  const label = (a) => (!a.setUp ? 'Not set up' : a.disabled ? 'Disabled' : 'Enabled');
  host.innerHTML = (status.available ? '' : warning(NOT_CONFIGURED)) +
    `<section class="vault-card"><h3>Google Authenticator</h3>
    <ul class="vault-list">${status.admins.map((a) => `<li><span><b>${esc(a.name)}</b><small>${label(a)}</small></span>
      ${a.setUp ? `<span class="vault-actions"><button class="btn sm" data-toggle="${a.id}">${a.disabled ? 'Enable' : 'Disable'}</button><button class="btn sm" data-reset="${a.id}">Reset</button></span>` : ''}</li>`).join('')}</ul>
    ${!status.setUp && status.available ? '<button class="btn pri" data-setup>Add authenticator</button>' : ''}
    <div data-scan></div></section>`;

  const setup = host.querySelector('[data-setup]');
  if (setup) setup.addEventListener('click', () => modal({
    title: 'Add authenticator', body: PASSWORD_FIELD, submit: 'Continue',
    onSubmit: async () => { showScan(host, await post(`${API}/setup`, { password: typedPassword() }), reload); setup.hidden = true; }
  }));

  const confirmWithPassword = (button, id, action, submit, path, extra, done) => {
    const admin = status.admins.find((a) => a.id === Number(button.dataset[id]));
    modal({
      title: `${action} Google Authenticator of ${admin.name}`, body: PASSWORD_FIELD, submit, danger: submit !== 'Enable',
      onSubmit: async () => {
        await post(`${API}/${path}`, { adminId: admin.id, password: typedPassword(), ...extra(admin) });
        toast(done(admin));
        reload();
      }
    });
  };
  host.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () =>
    confirmWithPassword(b, 'reset', 'Reset', 'Reset', 'reset', () => ({}), () => 'Google Authenticator reset')));
  host.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const verb = b.textContent;
    confirmWithPassword(b, 'toggle', verb, verb, 'enabled', () => ({ enabled: verb === 'Enable' }), () => `Google Authenticator ${verb.toLowerCase()}d`);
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

/* ---------- Vault access ---------- */

export async function drawAccess(host) {
  let members;
  try {
    members = await get('/api/vault/access');
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  host.innerHTML = `<section class="vault-card"><h3>Vault access</h3>
    <ul class="vault-list">${members.map((m) => `<li><span><b>${esc(m.name)}</b><small>${m.role === 'ADMIN' ? 'Administrator' : esc(m.role)}${m.lockedUntil ? ` · locked until ${esc(fmtTime(m.lockedUntil))}` : ''}</small></span>
      <input type="checkbox" aria-label="Vault access for ${esc(m.name)}" data-user="${m.id}"${m.allowed ? ' checked' : ''}${m.role === 'ADMIN' ? ' disabled' : ''}></li>`).join('')}</ul></section>`;
  host.querySelectorAll('[data-user]').forEach((tick) => tick.addEventListener('change', async () => {
    const path = `/api/vault/access/${tick.dataset.user}`;
    await busy(tick, () => (tick.checked ? put(path) : del(path)));
    drawAccess(host);
  }));
}
