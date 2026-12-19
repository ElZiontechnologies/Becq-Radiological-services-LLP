// Settings (Administration): company profile, users, roles and their permissions, report settings, audit log and security.
// Administrators only. Company details are saved through Accounts' own endpoint, so they are kept once.

import { $, $$, PAGE_SIZE, STATES, busy, comingSoon, del, empty, esc, field, fmtTime, formValues, get, icon, input, modal, options, pageHead,
  pager, patch, post, put, query, searchBox, select, skeleton, table, textarea, toast, badge, debounce } from '../core.js';
import { renderSettings as renderReportSettings } from '../reports/settings.js';
import '../reports/index.js';
import '../../css/settings.css';
import { drawAccess, drawAuthenticator } from '../vault/settings.js';
import { messagingSettings } from '../reminders/index.js';
import { previewLines, ring } from '../views/studio.js';
import { rowActions, wireRowActions } from '../views/datatable.js';

const TABS = [['company', 'Company profile'], ['users', 'Users'], ['roles', 'Roles'], ['categories', 'Client categories'],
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
  ({ company, users, roles, categories, report, messaging: messagingSettings, audit, security })[tab](host, me);
}

/* ---------- Client categories ---------- */

/**
 * The words in a client's name that choose its Type ("Smile Dental Clinic" → Dental). The first category, top to bottom,
 * with one of its words in the name wins. A category whose type does not exist yet fills nothing until one is chosen.
 */
async function categories(host) {
  const [rows, types] = await Promise.all([get('/api/clients/categories'), get('/api/clients/folders')]);
  const typeOptions = Object.fromEntries(types.map((t) => [t.code, t.name]));
  host.innerHTML = `<p class="sub">When a new client is added, the words in its name choose its Type. The first category from the top whose word
      is in the name wins, so “Smile Dental Clinic” is Dental, not Clinic. Words match whole words only. Separate words with commas.</p>
    ${table(['Category', 'Goes into Type', 'Words in the name', ''], rows.map((c) => `<tr data-cat="${c.id}">
      <td><b>${esc(c.name)}</b></td>
      <td><select data-folder aria-label="${esc(c.name)} goes into">${options(typeOptions, c.folderCode || '', 'No such type yet')}</select></td>
      <td><textarea data-words rows="2" aria-label="${esc(c.name)} words">${esc(c.words.join(', '))}</textarea></td>
      <td><button type="button" class="btn sm" data-save>Save</button></td></tr>`))}`;
  $$('[data-save]', host).forEach((b) => b.addEventListener('click', () => {
    const tr = b.closest('tr');
    busy(b, async () => {
      await put(`/api/clients/categories/${tr.dataset.cat}`, {
        folderCode: $('[data-folder]', tr).value,
        words: $('[data-words]', tr).value.split(',').map((w) => w.trim()).filter(Boolean)
      });
      toast('Category saved');
    });
  }));
}

const val = (o, k) => o[k] ?? '';

/* ---------- Company profile ---------- */

async function company(host) {
  const [p, c] = await Promise.all([get('/api/accounts/profile'), get('/api/settings/company')]);
  host.innerHTML = `<form class="form crm-form studio set-studio" novalidate>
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
  companyLayout(form);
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

/** What a complete company profile has: the details printed on reports and invoices. */
const COMPANY_WANTED = [['companyName', 'company name'], ['address', 'address'], ['city', 'city'], ['pincode', 'PIN code'],
  ['phone', 'phone'], ['email', 'email'], ['gstin', 'GSTIN'], ['pan', 'PAN'], ['aerbAuthorisation', 'AERB authorisation no.'],
  ['bankName', 'bank name'], ['bankAccount', 'account number'], ['bankIfsc', 'IFSC']];

/**
 * The company form in the app's studio layout, under the Settings tabs: its sections listed on the left, the form in the
 * middle, and on the right a live preview of the letterhead details with Save. The fields and what is saved stay the same.
 */
function companyLayout(form) {
  const sections = $$('fieldset', form);
  const note = $('p.sub', form);
  const actions = $('.form-actions', form);
  const nav = document.createElement('nav');
  nav.className = 'st-nav';
  nav.setAttribute('aria-label', 'Sections');
  nav.innerHTML = sections.map((s, i) => `<button type="button" data-go="${i}"><i>${i + 1}</i><span>${esc($('legend', s).textContent)}</span></button>`).join('');
  const main = document.createElement('div');
  main.className = 'st-main';
  main.append(...sections);
  const aside = document.createElement('aside');
  aside.className = 'st-side';
  aside.innerHTML = '<small>Live preview</small><div class="st-card" aria-live="off"></div><small class="set-meter" data-meter></small>';
  aside.append(actions, note);
  form.replaceChildren(nav, main, aside);

  const buttons = $$('[data-go]', nav);
  const mark = (at) => buttons.forEach((b, i) => {
    b.classList.toggle('on', i === at);
    if (i === at) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  mark(0);
  buttons.forEach((b, i) => b.addEventListener('click', () => {
    mark(i);
    sections[i].scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('input, select, textarea', sections[i])?.focus({ preventScroll: true });
  }));
  form.addEventListener('focusin', (e) => {
    const at = sections.findIndex((s) => s.contains(e.target));
    if (at >= 0) mark(at);
  });

  const draw = () => {
    const v = formValues(form);
    const missing = COMPANY_WANTED.filter(([k]) => !String(v[k] || '').trim()).map(([, l]) => l);
    const percent = Math.round(100 * (COMPANY_WANTED.length - missing.length) / COMPANY_WANTED.length);
    const place = [v.city, STATES[v.companyStateCode], v.pincode].filter(Boolean).join(', ');
    const lines = [['Address', [v.address, place].filter(Boolean).join(', ')], ['Phone', v.phone], ['Email', v.email],
      ['Website', v.website], ['GSTIN', v.gstin], ['PAN', v.pan], ['AERB no.', v.aerbAuthorisation], ['NABL no.', v.nablCertificate],
      ['Bank', [v.bankName, v.bankIfsc].filter(Boolean).join(' · ')], ['Periodic QA', v.qaFrequencyMonths ? `Every ${v.qaFrequencyMonths} months` : '']];
    $('.st-card', aside).innerHTML = `<div class="pv-head"><span class="pv-mark">${esc(initials(v.companyName) || '?')}</span>${ring(percent, `Profile ${percent}% complete`)}</div>
      <b class="pv-name">${esc(v.companyName || 'Company name')}</b><span class="pv-sub">${esc(v.tagline || 'Tagline')}</span>${previewLines(lines)}`;
    $('[data-meter]', aside).textContent = `Profile ${percent}% complete` + (missing.length ? ` · missing: ${missing.join(', ')}` : '');
  };
  draw();
  form.addEventListener('input', draw);
  form.addEventListener('change', draw);
}

/* ---------- Users ---------- */

const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
const statusSwitch = (u, me) => `<label class="set-switch" title="${u.active ? 'Active' : 'Disabled'}"><input type="checkbox" data-active="${u.id}"${u.active ? ' checked' : ''}${u.id === me.id ? ' disabled' : ''} aria-label="${esc(u.active ? 'Active' : 'Disabled')}"><span></span></label>`;

/** "Never", "just now", "5m ago", "3h ago", "12d ago", then the date. */
function shortAgo(instant) {
  if (!instant) return 'Never';
  const min = Math.floor((Date.now() - new Date(instant).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  if (min < 1440) return `${Math.floor(min / 60)}h ago`;
  if (min < 43200) return `${Math.floor(min / 1440)}d ago`;
  return fmtTime(instant);
}

const USER_SORTS = { name: (u) => u.name.toLowerCase(), username: (u) => u.username, role: (u) => u.roleName.toLowerCase(),
  lastLoginAt: (u) => u.lastLoginAt || '', active: (u) => (u.active ? 1 : 0) };

async function users(host, me) {
  const [list, opts] = await Promise.all([get('/api/settings/users'), get('/api/settings/options')]);
  const state = { q: '', role: '', status: '', size: PAGE_SIZE, page: 1, sort: '', dir: 1 };
  host.innerHTML = `<div class="filters set-users-bar">
      ${searchBox('Search name or username')}
      ${select('roleFilter', '<option value="">All Roles</option>' + opts.roles.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join(''), 'data-role aria-label="Role"')}
      ${select('statusFilter', options({ '': 'All Status', active: 'Active', disabled: 'Disabled' }, ''), 'data-status aria-label="Status"')}
      <button class="btn pri" data-add>+ Add user</button></div>
    <div data-list></div>`;
  const shown = () => {
    const rows = list.filter((u) => (!state.q || `${u.name} ${u.username}`.toLowerCase().includes(state.q))
      && (!state.role || String(u.roleId) === state.role)
      && (!state.status || (state.status === 'active') === u.active));
    const key = USER_SORTS[state.sort];
    return key ? rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * state.dir) : rows;
  };
  const head = (key, label) => `<button type="button" class="set-sort${state.sort === key ? (state.dir > 0 ? ' up' : ' down') : ''}" data-sort="${key}">${esc(label)}<span aria-hidden="true"></span></button>`;
  const draw = () => {
    const rows = shown();
    const pages = Math.max(1, Math.ceil(rows.length / state.size));
    state.page = Math.min(Math.max(1, state.page), pages);
    const from = (state.page - 1) * state.size;
    const pageRows = rows.slice(from, from + state.size);
    $('[data-list]', host).innerHTML = `<div class="wide-list vx-table set-users">` + (rows.length
      ? table(['#', head('name', 'User'), head('username', 'Username'), head('role', 'Role'), head('lastLoginAt', 'Last Login'), head('active', 'Status'), 'Actions'], pageRows.map((u, i) => `<tr>
        <td class="set-num">${from + i + 1}</td>
        <td><span class="set-user"><span class="set-avatar" aria-hidden="true">${esc(initials(u.name) || '?')}</span>${esc(u.name)}</span></td>
        <td>${esc(u.username)}</td><td>${esc(u.roleName)}</td>
        <td class="set-when">${esc(shortAgo(u.lastLoginAt))}</td>
        <td class="set-center"><span class="set-status">${statusSwitch(u, me)}${u.active && u.locked ? badge('Locked', 'amber') : ''}</span></td>
        <td class="act-cell">${rowActions(u.name, u.id, [{ icon: 'edit', label: 'Edit user', act: 'edit' }, { icon: 'login', label: 'Reset password', act: 'pass' }])}</td></tr>`))
      : empty('No users found.')) + '</div>' + pager({ total: rows.length, page: state.page, pageSize: state.size }, { count: true });
    $$('[data-sort]', host).forEach((b) => b.addEventListener('click', () => {
      state.dir = state.sort === b.dataset.sort ? -state.dir : 1;
      state.sort = b.dataset.sort;
      draw();
    }));
    // The "⋯" in each row springs out Edit user and Reset password, as in the other lists.
    wireRowActions($('[data-list]', host), () => {}, (act, id) => {
      const u = list.find((x) => x.id === id);
      if (act === 'edit') userDialog(u, opts, reload);
      if (act === 'pass') passwordDialog(u);
    });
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
    $$('[data-go]', host).forEach((b) => b.addEventListener('click', () => { state.page = Number(b.dataset.go); draw(); }));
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
    body: field('name', 'Full name', input('name', user ? user.name : '', 'maxlength="120" data-rule="person"'), { required: true }) +
      (isNew ? field('username', 'Username', input('username', '', 'maxlength="64" autocapitalize="none" spellcheck="false" data-rule="newUsername"'), { required: true }) : '') +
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
    body: `${readOnly ? `<div class="note">${esc('Administrator always has every permission.')}</div>` : `<div class="pm-tools"><button type="button" class="pm-link" data-reset>↺ Reset changes</button><button type="button" class="pm-link" data-clear>${icon('delete')} Clear all</button></div>`}
      <div class="pm-matrix"><table class="pm-table"><thead><tr><th>Module</th>${opts.actions.map((a) => `<th>${esc(a.label)}</th>`).join('')}</tr></thead>
      ${opts.groups.map((g) => `<tbody data-group="${esc(g.key)}"><tr class="pm-group"><th colspan="${actions.length + 1}">
          <button type="button" class="pm-fold" data-fold="${esc(g.key)}" aria-expanded="true" aria-label="Collapse ${esc(g.label)}">▾</button>
          <label>${box(`data-gbox="${esc(g.key)}"`, false)} ${esc(g.label)}</label> <span class="pm-count" data-gcount="${esc(g.key)}"></span></th></tr>
        ${g.modules.map((m) => `<tr class="pm-row" data-row="${esc(m.key)}"><td><label>${box(`data-rbox="${esc(m.key)}"`, false)} ${esc(m.label)}</label></td>
          ${actions.map((a) => `<td>${box(`data-cell="${esc(id(m.key, a))}" aria-label="${esc(m.label + ' ' + a.toLowerCase())}"`, chosen.has(id(m.key, a)))}</td>`).join('')}</tr>`).join('')}
      </tbody>`).join('')}</table></div>
`,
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
  // The count sits in the footer, left of Cancel and Update; × closes like Cancel.
  $('.dialog-actions', dlg).insertAdjacentHTML('afterbegin', '<span class="pm-total" data-total></span>');
  $('.dialog > h3', dlg).insertAdjacentHTML('beforeend', '<button type="button" class="pm-x" aria-label="Close">×</button>');
  $('.pm-x', dlg).addEventListener('click', () => $('[data-close]', dlg).click());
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
  const found = await get('/api/settings/audit/options');
  const modules = Object.keys(found.actions);
  const pick = (name, label, values) => `<select data-f="${name}" aria-label="${label}"><option value="">${label}</option>${values.map((v) => `<option>${esc(v)}</option>`).join('')}</select>`;
  const actionsOf = (module) => [...new Set(module ? found.actions[module] : Object.values(found.actions).flat())].sort();
  host.innerHTML = `<div class="filters set-audit-bar">${searchBox('Search the log')}
      ${pick('user', 'All users', found.users)}${pick('module', 'All modules', modules)}${pick('action', 'All actions', actionsOf(''))}
      <input type="text" data-f="record" aria-label="Record" placeholder="Record, e.g. Client #12" maxlength="60">
      <label class="set-date">From <input type="date" data-f="from"></label><label class="set-date">To <input type="date" data-f="to"></label>
      <span class="set-count" data-count></span><button type="button" class="btn sm" data-export>Export</button></div><div data-list></div>`;
  const SIZE = 50;
  let page = 0;
  let asked = 0;
  const of = (name) => $(`[data-f="${name}"]`, host);
  const filter = () => ({ q: $('[data-search]', host).value.trim(),
    ...Object.fromEntries(['user', 'module', 'action', 'record', 'from', 'to'].map((f) => [f, of(f).value.trim()])) });
  // Sign-ins in green, failures and locks in red, the rest in grey.
  const tone = (action) => (/fail|lock|denied|refused|wrong/i.test(action) ? 'red' : /signed in/i.test(action) ? 'green' : 'grey');
  const draw = async () => {
    const mine = ++asked;
    const f = filter();
    if (f.from && f.to && f.from > f.to) { toast('The From date is after the To date', 'bad'); return; }
    const r = await get('/api/settings/audit' + query({ ...f, page, size: SIZE }));
    if (mine !== asked) return;
    $('[data-count]', host).textContent = `${r.total} entr${r.total === 1 ? 'y' : 'ies'}`;
    $('[data-export]', host).disabled = !r.total;
    $('[data-list]', host).innerHTML = r.items.length
      ? '<div class="wide-list vx-table set-audit">' + table(['When', 'User', 'Module', 'Action', 'Record', 'Details'], r.items.map((x) => `<tr><td class="nw">${esc(fmtTime(x.at))}</td>
          <td><span class="set-user"><span class="set-avatar" aria-hidden="true">${esc(initials(x.user) || '?')}</span>${esc(x.user)}</span></td>
          <td class="nw">${esc(x.module)}</td><td>${badge(x.action, tone(x.action))}</td><td class="nw">${esc(x.record || '–')}</td><td>${esc(x.text || '–')}</td></tr>`)) + '</div>' +
        pager({ total: r.total, page: page + 1, pageSize: SIZE }, { count: true })
      : empty('No activity found.');
    $$('[data-go]', host).forEach((b) => b.addEventListener('click', () => { page = Number(b.dataset.go) - 1; draw(); }));
  };
  const again = () => { page = 0; draw(); };
  $('[data-search]', host).addEventListener('input', debounce(again));
  of('record').addEventListener('input', debounce(again));
  of('module').addEventListener('change', () => {
    of('action').innerHTML = '<option value="">All actions</option>' + actionsOf(of('module').value).map((v) => `<option>${esc(v)}</option>`).join('');
  });
  ['user', 'module', 'action', 'from', 'to'].forEach((f) => of(f).addEventListener('change', again));
  $('[data-export]', host).addEventListener('click', () => { location.href = '/api/settings/audit/export' + query(filter()); });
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
