// Settings (Administration): company profile, users, roles and their permissions, report settings, audit log and security.
// Administrators only. Company details are saved through Accounts' own endpoint, so they are kept once.

import { $, $$, STATES, busy, comingSoon, del, empty, esc, field, fmtTime, formValues, get, input, modal, options, pageHead,
  patch, post, put, select, skeleton, table, textarea, toast, badge, debounce } from '../core.js';
import { renderSettings as renderReportSettings } from '../reports/settings.js';
import '../reports/index.js';
import '../../css/settings.css';
import { drawAccess, drawAuthenticator } from '../vault/settings.js';
import { messagingSettings } from '../reminders/index.js';

const TABS = [['company', 'Company profile'], ['users', 'Users'], ['roles', 'Roles'],
  ['report', 'Report settings & ULR'], ['messaging', 'Messaging'], ['audit', 'Audit log'], ['security', 'Security']];

export function settingsPage(box, me, to) {
  if (me.role !== 'ADMIN') {
    box.innerHTML = pageHead('Settings') + comingSoon('Settings');
    return;
  }
  box.classList.add('set-page');
  const tab = TABS.some(([k]) => k === to.params[0]) ? to.params[0] : 'company';
  box.innerHTML = pageHead('Settings', '', 'Company profile, users, roles, report settings, messaging, audit log and security.') +
    `<div class="tabs">${TABS.map(([k, l]) => `<a href="#settings/${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</a>`).join('')}</div><div data-tab>${skeleton()}</div>`;
  const host = $('[data-tab]', box);
  ({ company, users, roles, report, messaging: messagingSettings, audit, security })[tab](host, me);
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
      ${field('bankName', 'Bank name', input('bankName', val(c, 'bankName'), 'maxlength="120"'))}
      ${field('bankAccount', 'Account number', input('bankAccount', val(c, 'bankAccount'), 'maxlength="40"'))}
      ${field('bankIfsc', 'IFSC', input('bankIfsc', val(c, 'bankIfsc'), 'maxlength="11"'))}
      ${field('bankBranch', 'Branch', input('bankBranch', val(c, 'bankBranch'), 'maxlength="120"'))}
      ${field('upiId', 'UPI ID', input('upiId', val(c, 'upiId'), 'maxlength="80"'))}
    </fieldset>
    <fieldset><legend>QA defaults</legend>
      ${field('qaFrequencyMonths', 'Periodic QA frequency (months)', input('qaFrequencyMonths', val(c, 'qaFrequencyMonths'), 'type="number" min="1" max="60"'), { required: true })}
      ${field('dueSoonDays', 'Show "due soon" within (days)', input('dueSoonDays', val(c, 'dueSoonDays'), 'type="number" min="1" max="365"'), { required: true })}
      ${field('publicBaseUrl', 'Site address for QR codes', input('publicBaseUrl', val(c, 'publicBaseUrl'), 'maxlength="300" placeholder="https://qa.becq.in"'), { hint: 'Equipment QR codes open this address' })}
    </fieldset>
    <p class="sub">Invoice prefix, SAC code and GST rate are under Accounts → Business details. The NABL QR code, authorised signature and company seal are uploaded under <a href="#settings/report">Report settings &amp; ULR</a>.</p>
    <div class="form-actions"><button class="btn pri">Save changes</button></div></form>`;
  const form = $('form', host);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(form);
    busy($('.btn.pri', form), async () => {
      // Accounts saves the business details; Settings saves the bank and the rest.
      await put('/api/accounts/profile', pick(v, ['companyName', 'address', 'phone', 'email', 'gstin', 'pan']));
      await put('/api/settings/company', { ...c, ...pick(v, ['tagline', 'city', 'pincode', 'website', 'aerbAuthorisation',
        'nablCertificate', 'bankName', 'bankAccount', 'bankIfsc', 'bankBranch', 'upiId', 'companyStateCode']), state: STATES[v.companyStateCode] || '',
        qaFrequencyMonths: Number(v.qaFrequencyMonths), dueSoonDays: Number(v.dueSoonDays), publicBaseUrl: v.publicBaseUrl || '' });
      toast('Company profile saved');
    }, form);
  });
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? '']));

/* ---------- Users ---------- */

const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
const statusSwitch = (u, me) => `<label class="set-switch" title="${u.active ? 'Active' : 'Disabled'}"><input type="checkbox" data-active="${u.id}"${u.active ? ' checked' : ''}${u.id === me.id ? ' disabled' : ''} aria-label="${esc(u.active ? 'Active' : 'Disabled')}"><span></span></label>`;

async function users(host, me) {
  const [list, opts] = await Promise.all([get('/api/settings/users'), get('/api/settings/options')]);
  const state = { q: '', role: '', status: '', size: 10, page: 1 };
  host.innerHTML = `<div class="toolbar">
      <input type="search" data-search placeholder="Search name or username…" maxlength="100" aria-label="Search users">
      ${select('roleFilter', '<option value="">All roles</option>' + opts.roles.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join(''), 'data-role aria-label="Role"')}
      ${select('statusFilter', options({ '': 'All statuses', active: 'Active', disabled: 'Disabled' }, ''), 'data-status aria-label="Status"')}
      <span class="sp"></span><button class="btn pri" data-add>Add user</button></div>
    <div data-list></div>`;
  const shown = () => list.filter((u) => (!state.q || `${u.name} ${u.username}`.toLowerCase().includes(state.q))
    && (!state.role || String(u.roleId) === state.role)
    && (!state.status || (state.status === 'active') === u.active));
  const draw = () => {
    const rows = shown();
    const pages = Math.max(1, Math.ceil(rows.length / state.size));
    state.page = Math.min(state.page, pages);
    const from = (state.page - 1) * state.size;
    const pageRows = rows.slice(from, from + state.size);
    $('[data-list]', host).innerHTML = (rows.length ? '<div class="wide-list vx-table set-users">' + table(['#', 'User', 'Username', 'Role', 'Last login', 'Status', 'Actions'], pageRows.map((u, i) => `<tr>
        <td class="sub">${from + i + 1}</td>
        <td><span class="set-user"><span class="set-avatar" aria-hidden="true">${esc(initials(u.name))}</span><b>${esc(u.name)}</b></span></td>
        <td class="mono">${esc(u.username)}</td><td>${esc(u.roleName)}</td>
        <td>${esc(u.lastLoginAt ? fmtTime(u.lastLoginAt) : 'Never')}</td>
        <td><span class="set-status">${statusSwitch(u, me)}${u.active && u.locked ? badge('Locked', 'amber') : ''}</span></td>
        <td class="nw"><button class="btn sm" data-edit="${u.id}">Edit</button> <button class="btn sm" data-pass="${u.id}">Reset password</button></td></tr>`)) + '</div>'
      : empty('No users found.')) +
      `<div class="set-pager"><label>Rows per page ${select('size', options({ 10: '10', 25: '25', 50: '50' }, String(state.size)), 'data-size')}</label>
        <span class="sub">${rows.length ? `${from + 1}–${from + pageRows.length} of ${rows.length}` : '0 of 0'}</span>
        <button class="btn sm" data-prev${state.page <= 1 ? ' disabled' : ''}>Previous</button><button class="btn sm" data-next${state.page >= pages ? ' disabled' : ''}>Next</button></div>`;
    $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => userDialog(list.find((u) => String(u.id) === b.dataset.edit), opts, reload)));
    $$('[data-pass]', host).forEach((b) => b.addEventListener('click', () => passwordDialog(list.find((u) => String(u.id) === b.dataset.pass))));
    $$('[data-active]', host).forEach((box) => box.addEventListener('change', async () => {
      const u = list.find((x) => String(x.id) === box.dataset.active);
      box.disabled = true;
      try {
        await patch(`/api/settings/users/${u.id}/active`, { active: box.checked });
        u.active = box.checked;
        toast(u.active ? `${u.name} enabled` : `${u.name} disabled and signed out`);
      } catch (error) {
        box.checked = u.active;
        toast(error.message, 'bad');
      } finally {
        box.disabled = false;
      }
    }));
    $('[data-size]', host).addEventListener('change', (e) => { state.size = Number(e.target.value); state.page = 1; draw(); });
    $('[data-prev]', host).addEventListener('click', () => { state.page--; draw(); });
    $('[data-next]', host).addEventListener('click', () => { state.page++; draw(); });
  };
  const reload = () => users(host, me);
  $('[data-search]', host).addEventListener('input', debounce((e) => { state.q = e.target.value.trim().toLowerCase(); state.page = 1; draw(); }));
  $('[data-role]', host).addEventListener('change', (e) => { state.role = e.target.value; state.page = 1; draw(); });
  $('[data-status]', host).addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; draw(); });
  $('[data-add]', host).addEventListener('click', () => userDialog(null, opts, reload));
  draw();
}

const roleOptions = (opts, selected) => opts.roles.map((r) => `<option value="${r.id}"${r.id === selected ? ' selected' : ''}>${esc(r.name)}</option>`).join('');

function passwordDialog(u) {
  modal({ title: `New password for ${u.name}`, submit: 'Set password',
    body: field('password', 'New password', input('password', '', 'type="password" autocomplete="new-password" maxlength="128"'), { required: true }),
    onSubmit: async (v) => { await post(`/api/settings/users/${u.id}/password`, { password: v.password }); toast('Password changed'); } });
}

function userDialog(user, opts, reload) {
  const isNew = !user;
  const defaultRole = (opts.roles.find((r) => r.builtIn && r.baseRole === 'ENGINEER') || opts.roles[0] || {}).id;
  modal({
    title: isNew ? 'Add user' : `Edit ${user.name}`, submit: isNew ? 'Add user' : 'Save',
    body: field('name', 'Full name', input('name', user ? user.name : '', 'maxlength="120"'), { required: true }) +
      (isNew ? field('username', 'Username', input('username', '', 'maxlength="64" autocapitalize="none" spellcheck="false"'), { required: true }) : '') +
      field('roleId', 'Role', select('roleId', roleOptions(opts, user ? user.roleId : defaultRole))) +
      field('active', 'Status', select('active', options({ true: 'Active', false: 'Disabled' }, String(user ? user.active : true)))) +
      (isNew ? field('password', 'Password', input('password', '', 'type="password" autocomplete="new-password" maxlength="128"'), { required: true }) : ''),
    onSubmit: async (v) => {
      const body = { name: v.name, roleId: Number(v.roleId), active: v.active === 'true' };
      if (isNew) await post('/api/settings/users', { ...body, username: v.username, password: $('#modal #f-password').value });
      else await put(`/api/settings/users/${user.id}`, body);
      toast(isNew ? 'User added' : 'User saved');
      reload();
    }
  });
}

/* ---------- Roles ---------- */

async function roles(host) {
  const [list, opts] = await Promise.all([get('/api/settings/roles'), get('/api/settings/options')]);
  host.innerHTML = '<div class="toolbar"><span class="sp"></span><button class="btn pri" data-add>Add role</button></div>' +
    '<div class="wide-list vx-table">' + table(['Role', 'Based on', 'Type', 'Users', 'Actions'], list.map((r) => `<tr>
      <td><b>${esc(r.name)}</b>${r.description ? `<div class="sub">${esc(r.description)}</div>` : ''}</td>
      <td>${esc(r.baseRoleName)}</td><td>${r.builtIn ? badge('Built-in', 'blue') : badge('Custom', 'grey')}</td><td>${r.users}</td>
      <td class="nw"><button class="btn sm" data-perm="${r.id}">Permissions</button>${r.editable ? ` <button class="btn sm" data-edit="${r.id}">Edit</button>` : ''}${r.builtIn ? '' : ` <button class="btn sm danger" data-del="${r.id}">Delete</button>`}</td></tr>`)) + '</div>';
  const reload = () => roles(host);
  const find = (id) => list.find((r) => String(r.id) === id);
  $('[data-add]', host).addEventListener('click', () => roleDialog(null, opts, reload));
  $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => roleDialog(find(b.dataset.edit), opts, reload)));
  $$('[data-perm]', host).forEach((b) => b.addEventListener('click', () => permissionsDialog(find(b.dataset.perm), opts, reload)));
  $$('[data-del]', host).forEach((b) => b.addEventListener('click', () => {
    const r = find(b.dataset.del);
    modal({ title: `Delete ${r.name}?`, submit: 'Delete role', danger: true, body: '',
      onSubmit: async () => { await del(`/api/settings/roles/${r.id}`); toast('Role deleted'); reload(); } });
  }));
}

function roleDialog(role, opts, reload) {
  const isNew = !role;
  const bases = Object.fromEntries(Object.entries(opts.baseRoles).filter(([k]) => k !== 'ADMIN' || (role && role.baseRole === 'ADMIN')));
  modal({
    title: isNew ? 'Add role' : `Edit ${role.name}`, submit: isNew ? 'Add role' : 'Save',
    body: field('name', 'Name', input('name', role ? role.name : '', 'maxlength="80"'), { required: true }) +
      field('baseRole', 'Based on', select('baseRole', options(bases, role ? role.baseRole : 'ENGINEER'), role && role.builtIn ? 'disabled' : '')) +
      field('description', 'Description', textarea('description', role ? role.description : '', 'rows="2" maxlength="300"'), { wide: true }),
    onSubmit: async (v) => {
      const body = { name: v.name, baseRole: role && role.builtIn ? role.baseRole : v.baseRole, description: v.description || '' };
      if (isNew) {
        const saved = await post('/api/settings/roles', body);
        toast('Role added');
        reload();
        const created = { id: saved.id, name: body.name, editable: true };
        setTimeout(() => permissionsDialog(created, opts, reload));
      } else {
        await put(`/api/settings/roles/${role.id}`, body);
        toast('Role saved');
        reload();
      }
    }
  });
}

/** "Permissions – <Role>": modules grouped as in the sidebar, one checkbox per action. */
async function permissionsDialog(role, opts, reload) {
  const data = await get(`/api/settings/roles/${role.id}/permissions`);
  const readOnly = !data.role.editable;
  const actions = opts.actions.map((a) => a.key);
  const modules = opts.groups.flatMap((g) => g.modules.map((m) => m.key));
  const total = modules.length * actions.length;
  const id = (m, a) => `${m}:${a}`;
  const initial = new Set(Object.entries(data.permissions).flatMap(([m, list]) => list.map((a) => id(m, a))));
  let chosen = new Set(initial);
  const collapsed = new Set();
  const box = (attrs, checked) => `<input type="checkbox" ${attrs}${checked ? ' checked' : ''}${readOnly ? ' disabled' : ''}>`;
  modal({
    title: `Permissions – ${data.role.name}`, submit: 'Update',
    body: `${readOnly ? `<div class="note">${esc('Administrator always has every permission.')}</div>` : `<div class="pm-tools"><button type="button" class="btn sm" data-reset>Reset changes</button><button type="button" class="btn sm" data-clear>Clear all</button></div>`}
      <div class="pm-matrix"><table class="pm-table"><thead><tr><th>Module</th>${opts.actions.map((a) => `<th>${esc(a.label)}</th>`).join('')}</tr></thead>
      ${opts.groups.map((g) => `<tbody data-group="${esc(g.key)}"><tr class="pm-group"><th colspan="${actions.length + 1}">
          <button type="button" class="pm-fold" data-fold="${esc(g.key)}" aria-expanded="true" aria-label="Collapse ${esc(g.label)}">▾</button>
          <label>${box(`data-gbox="${esc(g.key)}"`, false)} ${esc(g.label)}</label><span class="pm-count" data-gcount="${esc(g.key)}"></span></th></tr>
        ${g.modules.map((m) => `<tr class="pm-row" data-row="${esc(m.key)}"><td><label>${box(`data-rbox="${esc(m.key)}"`, false)} ${esc(m.label)}</label></td>
          ${actions.map((a) => `<td>${box(`data-cell="${esc(id(m.key, a))}" aria-label="${esc(m.label + ' ' + a.toLowerCase())}"`, chosen.has(id(m.key, a)))}</td>`).join('')}</tr>`).join('')}
      </tbody>`).join('')}</table></div>
      <p class="pm-total sub" data-total></p>`,
    onSubmit: async () => {
      if (readOnly) return;
      const body = {};
      for (const key of chosen) { const [m, a] = key.split(':'); (body[m] = body[m] || []).push(a); }
      await put(`/api/settings/roles/${role.id}/permissions`, body);
      toast('Permissions updated');
      reload();
    }
  });
  const dlg = $('#modal');
  $('.dialog', dlg).classList.add('pm-dialog');
  $('[data-close]', dlg).textContent = 'Cancel';
  const submit = $('.btn.pri', dlg);
  if (readOnly) submit.hidden = true;
  const setTri = (el, n, of) => { el.checked = n === of && of > 0; el.indeterminate = n > 0 && n < of; };
  const sync = () => {
    $$('[data-cell]', dlg).forEach((c) => { c.checked = chosen.has(c.dataset.cell); });
    modules.forEach((m) => setTri($(`[data-rbox="${CSS.escape(m)}"]`, dlg), actions.filter((a) => chosen.has(id(m, a))).length, actions.length));
    opts.groups.forEach((g) => {
      const n = g.modules.reduce((sum, m) => sum + actions.filter((a) => chosen.has(id(m.key, a))).length, 0);
      const of = g.modules.length * actions.length;
      setTri($(`[data-gbox="${CSS.escape(g.key)}"]`, dlg), n, of);
      $(`[data-gcount="${CSS.escape(g.key)}"]`, dlg).textContent = `${n} / ${of}`;
      $$(`[data-group="${CSS.escape(g.key)}"] .pm-row`, dlg).forEach((tr) => { tr.hidden = collapsed.has(g.key); });
      const fold = $(`[data-fold="${CSS.escape(g.key)}"]`, dlg);
      fold.setAttribute('aria-expanded', String(!collapsed.has(g.key)));
      fold.classList.toggle('shut', collapsed.has(g.key));
    });
    $('[data-total]', dlg).textContent = `${chosen.size} of ${total} permissions selected`;
    const changed = chosen.size !== initial.size || [...chosen].some((k) => !initial.has(k));
    submit.disabled = readOnly || !changed;
  };
  const setRow = (m, on) => actions.forEach((a) => (on ? chosen.add(id(m, a)) : chosen.delete(id(m, a))));
  dlg.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.cell) {
      const [m, a] = t.dataset.cell.split(':');
      if (t.checked) {
        chosen.add(t.dataset.cell);
        // Other actions are no use without View.
        chosen.add(id(m, 'VIEW'));
      } else if (a === 'VIEW') {
        setRow(m, false);
      } else {
        chosen.delete(t.dataset.cell);
      }
    } else if (t.dataset.rbox) {
      setRow(t.dataset.rbox, t.checked);
    } else if (t.dataset.gbox) {
      opts.groups.find((g) => g.key === t.dataset.gbox).modules.forEach((m) => setRow(m.key, t.checked));
    } else {
      return;
    }
    sync();
  });
  dlg.addEventListener('click', (e) => {
    const fold = e.target.closest('[data-fold]');
    if (fold) { collapsed.has(fold.dataset.fold) ? collapsed.delete(fold.dataset.fold) : collapsed.add(fold.dataset.fold); sync(); }
    if (e.target.closest('[data-reset]')) { chosen = new Set(initial); sync(); }
    if (e.target.closest('[data-clear]')) { chosen.clear(); sync(); }
  });
  sync();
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
      ? '<div class="wide-list">' + table(['When', 'User', 'Action'], r.items.map((x) => `<tr><td class="nw">${esc(fmtTime(x.at))}</td><td>${esc(x.user)}</td><td>${esc(x.action)}</td></tr>`)) + '</div>' +
        `<div class="pager">${page > 0 ? '<button class="btn sm" data-prev>Newer</button>' : ''}${(page + 1) * 50 < r.total ? '<button class="btn sm" data-next>Older</button>' : ''}</div>`
      : empty('No activity found.');
    const prev = $('[data-prev]', host); if (prev) prev.addEventListener('click', () => { page--; draw(); });
    const next = $('[data-next]', host); if (next) next.addEventListener('click', () => { page++; draw(); });
  };
  $('[data-search]', host).addEventListener('input', debounce(() => { page = 0; draw(); }));
  draw();
}

/* ---------- Security: the Credential Manager's authenticator and vault access, and the feedback form's sheet ---------- */

function security(host) {
  host.innerHTML = '<div data-authenticator></div><div data-access></div><div data-feedback></div>';
  drawAuthenticator($('[data-authenticator]', host));
  drawAccess($('[data-access]', host));
  drawFeedbackSheet($('[data-feedback]', host));
}

/** The Google Sheet the feedback form writes to; Client Feedback shows it. The server reads it once before saving. */
async function drawFeedbackSheet(host) {
  let saved;
  try {
    saved = await get('/api/feedback/link');
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  host.innerHTML = `<section class="vault-card"><h3>Client feedback sheet</h3>
    <form class="form" novalidate>
      ${field('link', 'Responses sheet link', input('link', saved.link, 'maxlength="500" placeholder="https://docs.google.com/spreadsheets/d/…"'))}
      <p class="set-inline"><button class="btn pri">${saved.connected ? 'Save' : 'Connect sheet'}</button>
        ${saved.connected ? '<span class="sub">Connected</span>' : ''}</p>
    </form></section>`;
  const form = $('form', host);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.btn.pri', form), async () => {
      const { link } = formValues(form);
      await put('/api/feedback/link', { link });
      toast(link ? 'Feedback sheet connected' : 'Feedback sheet disconnected');
      drawFeedbackSheet(host);
    }, form);
  });
}
