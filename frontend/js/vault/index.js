// Password Management (PRD section 10). No inline styles: the Content Security Policy only allows stylesheets.

import { busy, empty, esc, field, formValues, get, input, modal, pageHead, post, skeleton, toast, warning } from '../core.js';
import { qrSvg } from '../qr.js';

const API = '/api/vault/authenticator';
const PASSWORD_FIELD = field('password', 'Your login password', input('password', '', 'type="password" autocomplete="current-password" maxlength="128"'), { required: true, wide: true });

export async function passwordsPage(box, me) {
  const head = pageHead('Password Management');
  if (me.role !== 'ADMIN') {
    box.innerHTML = head + empty('Password Management is being set up.');
    return;
  }
  box.innerHTML = head + skeleton(3);
  let status;
  try {
    status = await get(API);
  } catch (error) {
    box.innerHTML = head + empty(error.message);
    return;
  }
  draw(box, me, status);
}

function draw(box, me, status) {
  const reload = () => passwordsPage(box, me);
  box.innerHTML = pageHead('Password Management') +
    (status.available ? '' : warning('Password Management is not configured on the server (VAULT_KEY).')) +
    `<section class="vault-card"><h3>Google Authenticator</h3>
    <p class="vault-sub">The vault opens only with a 6-digit code from an Administrator's phone.</p>
    <ul class="vault-admins">${status.admins.map((a) => `<li><span><b>${esc(a.name)}</b><small>${a.setUp ? 'Set up' : 'Not set up'}</small></span>
      ${a.setUp ? `<button class="btn sm" data-reset="${a.id}">Reset</button>` : ''}</li>`).join('')}</ul>
    ${!status.setUp && status.available ? '<button class="btn pri" data-setup>Set up on my phone</button>' : ''}
    <div data-scan></div></section>`;

  const setup = box.querySelector('[data-setup]');
  if (setup) setup.addEventListener('click', () => modal({
    title: 'Set up Google Authenticator', body: PASSWORD_FIELD, submit: 'Continue',
    onSubmit: async (v) => { showScan(box, await post(`${API}/setup`, { password: v.password }), reload); setup.hidden = true; }
  }));

  box.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => {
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
