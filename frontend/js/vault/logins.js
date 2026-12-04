// What is inside the open vault: a table of the saved logins, and the clients with their machines and registration IDs.

import { MODALITIES, debounce, empty, esc, facts, field, get, input, modal, onClick, options, pager, post, put, query, refuse, searchBox, select, skeleton, table, textarea, toast } from '../core.js';
import { rowMenu } from '../compliance/menu.js';
import { del } from './index.js';

const PORTALS = { AERB_ELORA: 'AERB eLORA', EMAIL: 'Email', PACS_RIS: 'PACS / RIS', HIS: 'HIS', VENDOR: 'Vendor portal', OTHER: 'Other' };
const SHOWN_FOR_MS = 10000;
const HIDDEN = '••••••••';

const TABS = {
  logins: {
    label: 'Passwords', url: '/api/vault/credentials', word: 'password', none: 'No passwords found.',
    heads: ['S.No', 'Client', 'Machine', 'Registration IDs', 'Portal', 'Username', 'Password', ''],
    row: (c, vault, no) => `<tr>
      <td class="num">${no}</td>
      <td><button class="vault-link" data-client="${c.clientId}">${esc(c.clientName)}</button></td>
      <td>${c.equipmentId ? `${esc(machineName(c))}<small>${esc(c.serialNo)}</small>` : '–'}</td>
      <td>${ids([['AERB', c.aerbEquipmentId], ['Licence', c.licenceRegNo], ['eLORA', c.eloraInstituteId]])}</td>
      <td>${portal(c)}</td>
      <td>${esc(c.username)}</td>
      <td>${secret(c)}</td>
      <td>${manage(c, vault)}</td></tr>`
  },
  clients: {
    label: 'Clients', url: '/api/vault/clients', word: 'client', none: 'No clients found.',
    heads: ['S.No', 'Client', 'Code', 'City', 'Saved passwords'],
    row: (c, vault, no) => `<tr><td class="num">${no}</td><td><button class="vault-link" data-client="${c.id}">${esc(c.name)}</button></td>
      <td>${esc(c.code)}</td><td>${esc(c.city)}</td><td>${c.logins}</td></tr>`
  }
};

const machineName = (m) => [MODALITIES[m.modality] || m.modality, [m.make, m.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
const ids = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `<small>${k}: ${esc(v)}</small>`).join('') || '–';
const portal = (c) => `${esc(PORTALS[c.portal])}${/^https?:\/\//i.test(c.loginUrl || '') ? `<small><a href="${esc(c.loginUrl)}" target="_blank" rel="noopener noreferrer">Open site</a></small>` : ''}`;
const secret = (c) => `<span class="vault-secret"><code data-secret="${c.id}">${HIDDEN}</code>
  <button class="btn sm" data-show="${c.id}">Show</button></span>`;
/** The three-dot menu of a login. Everyone with the vault open may copy; only an Admin changes anything. */
const manage = (c, vault) => rowMenu(`<button data-copy="${c.id}">Copy password</button>${vault.canEdit
  ? `<button data-edit="${c.id}">Edit</button><button data-reset="${c.id}">Reset password</button><button class="co-danger" data-delete="${c.id}">Delete</button>` : ''}`);

/** A searchable, paged table of logins or of clients. vault = { guard, canEdit } */
export function showList(host, vault, view = { tab: 'logins', q: '', page: 1 }) {
  const tab = TABS[view.tab];
  host.innerHTML = `<div class="vault-tabs">${Object.entries(TABS).map(([key, t]) => `<button class="btn sm${key === view.tab ? ' pri' : ''}" data-tab="${key}">${t.label}</button>`).join('')}</div>
    <div class="filters">${searchBox('Search client, serial number, registration ID or username', view.q)}</div><div data-list>${skeleton(5)}</div>`;
  const list = host.querySelector('[data-list]');
  let latest = 0;
  const load = async () => {
    const mine = ++latest;
    let result;
    try {
      result = await vault.guard(get(tab.url + query({ q: view.q, page: view.page })));
    } catch (error) {
      list.innerHTML = empty(error.message);
      return;
    }
    // A slower, older search must not replace a newer one.
    if (mine !== latest) return;
    view.page = result.page;
    list.innerHTML = result.items.length
      ? `<div class="wide-list fit-list">${table(tab.heads, result.items.map((item, i) => tab.row(item, vault, (result.page - 1) * result.pageSize + i + 1)))}</div>` + pager(result, tab.word)
      : empty(tab.none);
    onClick(list, '[data-client]', (b) => showClient(host, vault, Number(b.dataset.client), view));
    onClick(list, '[data-page]', (b) => { view.page += Number(b.dataset.page); load(); });
    wireLogins(list, vault, result.items, load);
  };
  onClick(host, '[data-tab]', (b) => showList(host, vault, { tab: b.dataset.tab, q: view.q, page: 1 }));
  const type = debounce(load);
  host.querySelector('[data-search]').addEventListener('input', (e) => { view.q = e.target.value.trim(); view.page = 1; type(); });
  load();
}

async function showClient(host, vault, clientId, view) {
  host.innerHTML = skeleton(5);
  let data;
  try {
    data = await vault.guard(get(`/api/vault/clients/${clientId}`));
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  const { client, machines, credentials } = data;
  const reload = () => showClient(host, vault, clientId, view);
  const block = (title, facted, equipmentId) => {
    const rows = credentials.filter((c) => c.equipmentId === equipmentId)
      .map((c, i) => `<tr><td class="num">${i + 1}</td><td>${portal(c)}</td><td>${esc(c.username)}${c.notes ? `<small>${esc(c.notes)}</small>` : ''}</td><td>${secret(c)}</td><td>${manage(c, vault)}</td></tr>`);
    return `<section class="vault-card vault-block"><div class="vault-head"><h3>${esc(title)}</h3>
      ${vault.canEdit ? `<button class="btn sm" data-add="${equipmentId ?? ''}">Add password</button>` : ''}</div>
      ${facts(facted)}${rows.length ? `<div class="wide-list fit-list">${table(['S.No', 'Portal', 'Username', 'Password', ''], rows)}</div>` : ''}</section>`;
  };
  host.innerHTML = `<div class="vault-head"><div><h3>${esc(client.name)}</h3><p class="vault-sub">${esc(client.code)} · ${esc(client.city)}</p></div>
    <button class="btn sm" data-back>Back</button></div>` +
    block('Client logins', [['eLORA institute ID', client.eloraInstituteId]], null) +
    machines.map((m) => block(machineName(m),
      [['Serial number', m.serialNo], ['AERB equipment ID', m.aerbEquipmentId], ['Licence / registration no.', m.licenceRegNo]], m.id)).join('');

  onClick(host, '[data-back]', () => showList(host, vault, view));
  onClick(host, '[data-add]', (b) => openForm(vault, { clientId, equipmentId: b.dataset.add ? Number(b.dataset.add) : null }, null, reload));
  wireLogins(host, vault, credentials, reload);
}

/** Connects the Show button and the menu of the logins on screen. */
function wireLogins(root, vault, logins, reload) {
  const find = (id) => logins.find((c) => c.id === Number(id));
  const reveal = async (id, use) => (await vault.guard(post(`/api/vault/credentials/${id}/reveal`, { use }))).password;
  const attempt = async (button, work) => {
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      toast(error.message, 'bad');
    }
    button.disabled = false;
  };

  onClick(root, '[data-show]', (b) => attempt(b, async () => {
    const cell = root.querySelector(`[data-secret="${b.dataset.show}"]`);
    const password = await reveal(b.dataset.show, 'SHOW');
    cell.textContent = password;
    clearTimeout(cell.hideTimer);
    cell.hideTimer = setTimeout(() => { cell.textContent = HIDDEN; }, SHOWN_FOR_MS);
  }));
  onClick(root, '[data-copy]', (b) => attempt(b, async () => {
    const password = await reveal(b.dataset.copy, 'COPY');
    try {
      await navigator.clipboard.writeText(password);
    } catch (_) {
      toast('The browser did not allow copying. Use Show instead.', 'bad');
      return;
    }
    toast('Password copied');
  }));
  onClick(root, '[data-edit]', (b) => openForm(vault, {}, find(b.dataset.edit), reload));
  onClick(root, '[data-reset]', (b) => openReset(vault, find(b.dataset.reset), reload));
  onClick(root, '[data-delete]', (b) => {
    const c = find(b.dataset.delete);
    if (!confirm(`Delete the ${PORTALS[c.portal]} login ${c.username}? This can't be undone.`)) return;
    attempt(b, async () => {
      await vault.guard(del(`/api/vault/credentials/${c.id}`));
      reload();
    });
  });
}

const passwordField = (label, required) => field('password', label, input('password', '', 'type="password" maxlength="200" autocomplete="new-password"'), { required, wide: true });
// Read from the input itself: formValues trims, and a password is saved exactly as typed.
const typedPassword = () => document.querySelector('#f-password').value;

/** Replaces only the password; the rest of the login stays as saved. */
function openReset(vault, c, done) {
  modal({
    title: `Reset password of ${c.username}`,
    body: passwordField('New password', true),
    submit: 'Reset password',
    onSubmit: async () => {
      const password = typedPassword();
      if (!password) refuse('password', 'Enter the new password');
      const { portal: kind, loginUrl, username, notes } = c;
      await vault.guard(put(`/api/vault/credentials/${c.id}`, { portal: kind, loginUrl, username, notes, password }));
      toast('Password reset');
      done();
    }
  });
}

function openForm(vault, owner, c, done) {
  const v = c || {};
  modal({
    title: c ? 'Edit login' : 'Add password',
    body: field('portal', 'Portal', select('portal', options(PORTALS, v.portal, 'Choose portal')), { required: true, wide: true }) +
      field('loginUrl', 'Login URL', input('loginUrl', v.loginUrl || '', 'maxlength="300" inputmode="url"'), { wide: true }) +
      field('username', 'Username', input('username', v.username || '', 'maxlength="150" autocomplete="off"'), { required: true, wide: true }) +
      (c ? '' : passwordField('Password', true)) +
      field('notes', 'Notes', textarea('notes', v.notes || '', 'rows="2" maxlength="500"'), { wide: true }),
    submit: 'Save',
    onSubmit: async (values) => {
      const body = { ...values, ...owner, password: c ? null : typedPassword() };
      await vault.guard(c ? put(`/api/vault/credentials/${c.id}`, body) : post('/api/vault/credentials', body));
      toast('Saved');
      done();
    }
  });
}
