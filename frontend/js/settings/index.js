// Settings (Administration): company profile, users and their modules, numbering, report settings, audit log and
// security. Administrators only. Company details are saved through Accounts' own endpoint, so they are kept once.

import { $, $$, STATES, busy, comingSoon, empty, esc, field, fmtTime, formValues, get, input, modal, options, pageHead,
  post, put, select, skeleton, table, textarea, toast, badge, debounce } from '../core.js';
import { renderSettings as renderReportSettings } from '../reports/settings.js';
import '../reports/index.js';
import '../../css/settings.css';
import { drawAccess, drawAuthenticator } from '../vault/settings.js';

const TABS = [['company', 'Company profile'], ['users', 'Users & access'], ['numbering', 'Numbering'],
  ['report', 'Report settings & ULR'], ['audit', 'Audit log'], ['security', 'Security']];

export function settingsPage(box, me, to) {
  if (me.role !== 'ADMIN') {
    box.innerHTML = pageHead('Settings') + comingSoon('Settings');
    return;
  }
  box.classList.add('set-page');
  const tab = TABS.some(([k]) => k === to.params[0]) ? to.params[0] : 'company';
  box.innerHTML = pageHead('Settings', '', 'Company profile, users, numbering, report settings, audit log and security.') +
    `<div class="tabs">${TABS.map(([k, l]) => `<a href="#settings/${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</a>`).join('')}</div><div data-tab>${skeleton()}</div>`;
  const host = $('[data-tab]', box);
  ({ company, users, numbering, report, audit, security })[tab](host, me);
}

const val = (o, k) => o[k] ?? '';

/* ---------- Company profile ---------- */

async function company(host) {
  const [p, c] = await Promise.all([get('/api/accounts/profile'), get('/api/settings/company')]);
  host.innerHTML = `<form class="form crm-form" novalidate>
    <fieldset><legend>Company</legend>
      ${field('companyName', 'Company name', input('companyName', val(p, 'companyName'), 'maxlength="160" required'), { wide: true, required: true })}
      ${field('tagline', 'Tagline (printed under the name)', input('tagline', val(c, 'tagline'), 'maxlength="160"'), { wide: true })}
      ${field('address', 'Address', textarea('address', val(p, 'address'), 'rows="3" maxlength="400"'), { wide: true })}
      ${field('city', 'City', input('city', val(c, 'city'), 'maxlength="80"'))}
      ${field('companyStateCode', 'State', select('companyStateCode', options(STATES, c.companyStateCode)), { hint: 'Also decides CGST + SGST or IGST on invoices' })}
      ${field('pincode', 'PIN code', input('pincode', val(c, 'pincode'), 'maxlength="6" inputmode="numeric"'))}
      ${field('phone', 'Phone', input('phone', val(p, 'phone'), 'maxlength="40"'))}
      ${field('email', 'Email', input('email', val(p, 'email'), 'type="email" maxlength="120"'))}
      ${field('website', 'Website', input('website', val(c, 'website'), 'maxlength="120"'))}
    </fieldset>
    <fieldset><legend>Registration</legend>
      ${field('gstin', 'GSTIN', input('gstin', val(p, 'gstin'), 'maxlength="15" autocapitalize="characters"'))}
      ${field('pan', 'PAN', input('pan', val(p, 'pan'), 'maxlength="10" autocapitalize="characters"'))}
      ${field('aerbAuthorisation', 'AERB authorisation no.', input('aerbAuthorisation', val(c, 'aerbAuthorisation'), 'maxlength="60"'))}
      ${field('nablCertificate', 'NABL certificate no.', input('nablCertificate', val(c, 'nablCertificate'), 'maxlength="60"'))}
    </fieldset>
    <fieldset><legend>Bank (printed on invoices)</legend>
      ${field('bankName', 'Bank name', input('bankName', val(p, 'bankName'), 'maxlength="120"'))}
      ${field('bankAccount', 'Account number', input('bankAccount', val(p, 'bankAccount'), 'maxlength="40"'))}
      ${field('bankIfsc', 'IFSC', input('bankIfsc', val(p, 'bankIfsc'), 'maxlength="11"'))}
      ${field('bankBranch', 'Branch', input('bankBranch', val(p, 'bankBranch'), 'maxlength="120"'))}
      ${field('upiId', 'UPI ID', input('upiId', val(p, 'upiId'), 'maxlength="80"'))}
    </fieldset>
    <p class="sub">The NABL QR code, authorised signature and company seal are uploaded under <a href="#settings/report">Report settings &amp; ULR</a>.</p>
    <div class="form-actions"><button class="btn pri">Save changes</button></div></form>`;
  const form = $('form', host);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(form);
    busy($('.btn.pri', form), async () => {
      // Accounts' endpoint takes the whole profile; fields this tab does not show keep their values.
      await put('/api/accounts/profile', { ...p, ...pick(v, ['companyName', 'address', 'phone', 'email', 'gstin', 'pan',
        'bankName', 'bankAccount', 'bankIfsc', 'bankBranch', 'upiId']) });
      await put('/api/settings/company', { ...c, ...pick(v, ['tagline', 'city', 'pincode', 'website', 'aerbAuthorisation',
        'nablCertificate', 'companyStateCode']), state: STATES[v.companyStateCode] || '' });
      toast('Company profile saved');
    }, form);
  });
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? '']));

/* ---------- Users & access ---------- */

async function users(host, me) {
  const [list, opts] = await Promise.all([get('/api/settings/users'), get('/api/settings/options')]);
  const roleName = (r) => opts.roles[r] || r;
  const moduleNames = (u) => u.role === 'ADMIN' ? 'All modules'
    : u.modules.length ? u.modules.map((k) => (opts.modules.find((m) => m.key === k) || { label: k }).label).join(', ') : 'Dashboard and My work only';
  host.innerHTML = `<div class="note">${esc('Administrators see everything. For everyone else, tick the modules they may open: the others are hidden and refused. Dashboard and Staff Management → My work are always available.')}</div>
    <div class="toolbar"><span class="sp"></span><button class="btn pri" data-add>Add user</button></div>` +
    table(['User', 'Role', 'Modules', 'Last sign-in', 'Status', ''], list.map((u) => `<tr>
      <td><b>${esc(u.name)}</b><div class="sub mono">${esc(u.username)}</div></td><td>${esc(roleName(u.role))}</td>
      <td class="sub">${esc(moduleNames(u))}</td><td>${esc(u.lastLoginAt ? fmtTime(u.lastLoginAt) : 'Never')}</td>
      <td>${u.active ? badge(u.locked ? 'Locked' : 'Active', u.locked ? 'amber' : 'green') : badge('Disabled', 'grey')}</td>
      <td class="nw"><button class="btn sm" data-edit="${u.id}">Edit</button> <button class="btn sm" data-pass="${u.id}">Reset password</button></td></tr>`));
  const reload = () => users(host, me);
  $('[data-add]', host).addEventListener('click', () => userDialog(null, opts, reload));
  $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => userDialog(list.find((u) => String(u.id) === b.dataset.edit), opts, reload)));
  $$('[data-pass]', host).forEach((b) => b.addEventListener('click', () => {
    const u = list.find((x) => String(x.id) === b.dataset.pass);
    modal({ title: `New password for ${u.name}`, submit: 'Set password',
      body: field('password', 'New password', input('password', '', 'type="password" autocomplete="new-password" maxlength="128"'), { hint: 'At least 12 characters, not containing the username. They will be signed out everywhere.', required: true }),
      onSubmit: async (v) => { await post(`/api/settings/users/${u.id}/password`, { password: v.password }); toast('Password changed'); } });
  }));
}

function userDialog(user, opts, reload) {
  const isNew = !user;
  const has = (k) => !user || user.role === 'ADMIN' || user.modules.includes(k);
  const roleOptions = options(opts.roles, user ? user.role : 'ENGINEER');
  modal({
    title: isNew ? 'Add user' : `Edit ${user.name}`, submit: isNew ? 'Add user' : 'Save',
    body: field('name', 'Full name', input('name', user ? user.name : '', 'maxlength="120"'), { required: true }) +
      (isNew ? field('username', 'Username', input('username', '', 'maxlength="64" autocapitalize="none" spellcheck="false"'), { hint: 'Lowercase letters, digits, dot, dash or underscore', required: true }) : '') +
      field('role', 'Role', select('role', roleOptions)) +
      field('active', 'Status', select('active', options({ true: 'Active', false: 'Disabled' }, String(user ? user.active : true)))) +
      (isNew ? field('password', 'Password', input('password', '', 'type="password" autocomplete="new-password" maxlength="128"'), { hint: 'At least 12 characters', required: true }) : '') +
      `<div class="f wide" data-field="modules"><label>Modules this user can open</label><div class="module-ticks">${opts.modules.map((m) =>
        `<label class="tick"><input type="checkbox" name="module" value="${esc(m.key)}"${has(m.key) ? ' checked' : ''}> ${esc(m.label)}</label>`).join('')}</div>
        <div class="hint">Ignored for Administrators, who always see everything.</div><div class="err" role="alert"></div></div>`,
    onSubmit: async (v) => {
      const modules = $$('#modal input[name=module]:checked').map((c) => c.value);
      const body = { name: v.name, role: v.role, active: v.active === 'true', modules };
      if (isNew) await post('/api/settings/users', { ...body, username: v.username, password: $('#modal #f-password').value });
      else await put(`/api/settings/users/${user.id}`, body);
      toast(isNew ? 'User added' : 'User saved');
      reload();
    }
  });
}

/* ---------- Numbering ---------- */

async function numbering(host) {
  const [p, c] = await Promise.all([get('/api/accounts/profile'), get('/api/settings/company')]);
  host.innerHTML = `<form class="form crm-form" novalidate>
    <fieldset><legend>ULR (NABL) and QA test numbers</legend>
      <p class="sub wide">The ULR prefix, next running number and QA test prefix are set under <a href="#settings/report">Report settings &amp; ULR</a>, next to the rest of the printed report.</p>
    </fieldset>
    <fieldset><legend>Invoices</legend>
      ${field('invoicePrefix', 'Invoice prefix', input('invoicePrefix', val(p, 'invoicePrefix'), 'maxlength="10"'), { hint: 'Numbered per financial year, e.g. INV/26-27/0001', required: true })}
      ${field('sacCode', 'Default SAC code', input('sacCode', val(p, 'sacCode'), 'maxlength="8" inputmode="numeric"'), { required: true })}
      ${field('gstRate', 'Default GST %', input('gstRate', val(p, 'gstRate'), 'type="number" min="0" max="28" step="0.01"'), { required: true })}
      ${field('paymentDays', 'Payment due in (days)', input('paymentDays', val(p, 'paymentDays'), 'type="number" min="0" max="365"'))}
    </fieldset>
    <fieldset><legend>QA defaults</legend>
      ${field('qaFrequencyMonths', 'Periodic QA frequency (months)', input('qaFrequencyMonths', val(c, 'qaFrequencyMonths'), 'type="number" min="1" max="120"'), { required: true })}
      ${field('dueSoonDays', 'Show "due soon" within (days)', input('dueSoonDays', val(c, 'dueSoonDays'), 'type="number" min="1" max="365"'), { required: true })}
      ${field('publicBaseUrl', 'Site address for QR codes', input('publicBaseUrl', val(c, 'publicBaseUrl'), 'maxlength="300" placeholder="https://qa.becq.in"'), { hint: 'Equipment QR codes open this address' })}
    </fieldset>
    <div class="form-actions"><button class="btn pri">Save changes</button></div></form>`;
  const form = $('form', host);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(form);
    busy($('.btn.pri', form), async () => {
      await put('/api/accounts/profile', { ...p, invoicePrefix: v.invoicePrefix, sacCode: v.sacCode, gstRate: Number(v.gstRate),
        paymentDays: v.paymentDays === null ? null : Number(v.paymentDays) });
      await put('/api/settings/company', { ...c, qaFrequencyMonths: Number(v.qaFrequencyMonths), dueSoonDays: Number(v.dueSoonDays),
        publicBaseUrl: v.publicBaseUrl || '' });
      toast('Numbering saved');
    }, form);
  });
}

/* ---------- Report settings & ULR (the Reports module's own settings form) ---------- */

function report(host) {
  host.classList.add('qa-mod');
  renderReportSettings(host);
}

/* ---------- Audit log ---------- */

async function audit(host) {
  host.innerHTML = '<div class="toolbar"><input type="search" data-search placeholder="Search user or action…" maxlength="100"><span class="sub" data-count></span></div><div data-list></div>';
  let page = 0;
  const draw = async () => {
    const q = $('[data-search]', host).value.trim();
    const r = await get(`/api/settings/audit?page=${page}&size=50${q ? '&q=' + encodeURIComponent(q) : ''}`);
    $('[data-count]', host).textContent = `${r.total} entr${r.total === 1 ? 'y' : 'ies'}`;
    $('[data-list]', host).innerHTML = r.items.length
      ? table(['When', 'User', 'Action'], r.items.map((x) => `<tr><td class="nw">${esc(fmtTime(x.at))}</td><td>${esc(x.user)}</td><td>${esc(x.action)}</td></tr>`)) +
        `<div class="pager">${page > 0 ? '<button class="btn sm" data-prev>Newer</button>' : ''}${(page + 1) * 50 < r.total ? '<button class="btn sm" data-next>Older</button>' : ''}</div>`
      : empty('No activity found.');
    const prev = $('[data-prev]', host); if (prev) prev.addEventListener('click', () => { page--; draw(); });
    const next = $('[data-next]', host); if (next) next.addEventListener('click', () => { page++; draw(); });
  };
  $('[data-search]', host).addEventListener('input', debounce(() => { page = 0; draw(); }));
  draw();
}

/* ---------- Security: the Credential Manager's authenticator and vault access ---------- */

function security(host) {
  host.innerHTML = '<div data-authenticator></div><div data-access></div>';
  drawAuthenticator($('[data-authenticator]', host));
  drawAccess($('[data-access]', host));
}
