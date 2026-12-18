// What is inside the open vault: the table of saved logins, and adding or changing one.

import { MODALITIES, debounce, del, esc, facts, field, get, input, modal, onClick, post, put, query, refuse, searchBox, select, skeleton, toast } from '../core.js';
import { growingList } from '../compliance/list.js';
import { CREDENTIAL_IMPORT_FIELDS } from '../import-fields.js';
import { importOverlay } from '../views/importer.js';
import { confirmDelete, download, fetchAll, listTools, rowActions, wireListTools, wireRowActions } from '../views/datatable.js';

const SHOWN_FOR_MS = 10000;
const HIDDEN = '••••••••';
const HEADS = ['S.No', 'Client', 'Machine', 'Registration IDs', 'Portal', 'Username', 'Password', 'Actions'];

const machineName = (m) => [MODALITIES[m.modality] || m.modality, [m.make, m.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
const ids = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `<small>${k}: ${esc(v)}</small>`).join('') || '–';
const portal = (c) => `${esc(c.portal === 'AERB_ELORA' ? 'AERB eLORA' : c.portal)}${/^https?:\/\//i.test(c.loginUrl || '') ? `<small><a href="${esc(c.loginUrl)}" target="_blank" rel="noopener noreferrer">Open site</a></small>` : ''}`;
const secret = (c) => `<span class="vault-secret"><code data-secret="${c.id}">${HIDDEN}</code>
  <button class="btn sm" data-show="${c.id}">Show</button></span>`;
/** The actions of a login. Everyone with the vault open may copy; only an Admin changes anything. */
const manage = (c, vault) => rowActions(c.username, c.id, [{ icon: 'copy', label: 'Copy password', act: 'copy' },
  ...(vault.canEdit ? [{ icon: 'user', label: 'Update username', act: 'username' }, { icon: 'login', label: 'Update password', act: 'password' },
    { icon: 'delete', label: 'Delete' }] : [])]);

const row = (c, vault, no) => `<tr>
  <td class="num">${no}</td>
  <td>${esc(c.clientName)}</td>
  <td>${c.equipmentId ? `${esc(machineName(c))}<small>${esc(c.serialNo)}</small>` : '–'}</td>
  <td>${ids([['AERB', c.aerbEquipmentId], ['Licence', c.licenceRegNo], ['eLORA', c.eloraInstituteId]])}</td>
  <td>${portal(c)}</td>
  <td>${esc(c.username)}</td>
  <td>${secret(c)}</td>
  <td class="act-cell wide">${manage(c, vault)}</td></tr>`;

/** The searchable table of saved logins. vault = { guard, canEdit } */
export function showList(host, vault, view = { q: '', pages: 1 }) {
  host.innerHTML = `<div class="filters">${searchBox('Search client, serial number, registration ID or username', view.q)}
    ${vault.canEdit ? '<button class="btn pri" data-add>+ Add credential</button>' : ''}${listTools(vault.canEdit, { importHref: vault.canEdit ? '#credential-manager' : '' })}</div><div data-list>${skeleton(5)}</div>`;
  const list = host.querySelector('[data-list]');
  // The search runs on the server over every record, not only the rows on screen.
  const load = () => growingList(list, {
    heads: HEADS, word: 'password', none: 'No passwords found.', pages: view.pages, keep: (n) => { view.pages = n; },
    fetch: (page) => vault.guard(get('/api/vault/credentials' + query({ q: view.q, page }))),
    row: (c, no) => row(c, vault, no),
    wire: (rows, logins, reload) => wireLogins(rows, vault, logins, reload)
  });
  const type = debounce(load);
  host.querySelector('[data-search]').addEventListener('input', (e) => { view.q = e.target.value.trim(); view.pages = 1; type(); });
  wireListTools(host, {
    importWith: (from) => importOverlay({ ...IMPORT, send: vault.guard }, { from, onDone: load }),
    exportAs: async () => download('becq-credentials', EXPORT, await vault.guard(fetchAll('/api/vault/credentials', { q: view.q })))
  });
  onClick(host, '[data-add]', (b) => attempt(b, () => openAdd(vault, load)));
  load();
}

const IMPORT = {
  kind: 'credentials', title: 'Import credentials', noun: 'login', endpoint: '/api/vault/credentials/import', fields: CREDENTIAL_IMPORT_FIELDS,
  sample: 'Client\tMachine serial no.\tUsername\tPassword\nSample Hospital\t\tsample.user\tsample-password',
  columns: [['Client', (r) => esc(r.name || '–')], ['Machine', (r) => esc(r.serialNo || '–')], ['Username', (r) => esc(r.username || '–')]]
};

/** The logins found by the search, with the headings the import knows. Passwords stay in the vault. */
const EXPORT = [['Client', (c) => c.clientName], ['Machine', (c) => (c.equipmentId ? machineName(c) : '')], ['Machine serial no.', (c) => c.serialNo],
  ['AERB equipment ID', (c) => c.aerbEquipmentId], ['Licence / Reg. no.', (c) => c.licenceRegNo], ['eLORA institute ID', (c) => c.eloraInstituteId],
  ['Portal', () => 'AERB eLORA'], ['Login site', (c) => c.loginUrl], ['Username', (c) => c.username]];

async function attempt(button, work) {
  if (!button) button = {};
  button.disabled = true;
  try {
    await work();
  } catch (error) {
    toast(error.message, 'bad');
  }
  button.disabled = false;
}

/** Connects the Show button and the menu of the logins on screen. */
function wireLogins(root, vault, logins, reload) {
  const find = (id) => logins.find((c) => c.id === Number(id));
  const reveal = async (id, use) => (await vault.guard(post(`/api/vault/credentials/${id}/reveal`, { use }))).password;

  onClick(root, '[data-show]', (b) => attempt(b, async () => {
    const cell = b.closest('tr').querySelector('[data-secret]');
    const password = await reveal(b.dataset.show, 'SHOW');
    cell.textContent = password;
    clearTimeout(cell.hideTimer);
    cell.hideTimer = setTimeout(() => { cell.textContent = HIDDEN; }, SHOWN_FOR_MS);
  }));
  const copy = (id) => attempt(null, async () => {
    const password = await reveal(id, 'COPY');
    try {
      await navigator.clipboard.writeText(password);
    } catch (_) {
      toast('The browser did not allow copying. Use Show instead.', 'bad');
      return;
    }
    toast('Password copied');
  });
  wireRowActions(root, (id) => {
    const c = find(id);
    confirmDelete({
      title: `Delete ${c.username}`, note: "Its saved password is deleted too. This can't be undone.",
      word: c.username, what: 'login', remove: () => vault.guard(del(`/api/vault/credentials/${c.id}`)), done: reload
    });
  }, (act, id) => {
    if (act === 'copy') copy(id);
    else if (act === 'username') openUsername(vault, find(id), reload);
    else openPassword(vault, find(id), reload);
  });
}

const passwordField = (label) => field('password', label, input('password', '', 'type="password" maxlength="200" autocomplete="new-password"'), { required: true, wide: true });
// Read from the input itself: formValues trims, and a password is saved exactly as typed.
const typedPassword = () => document.querySelector('#f-password').value;
const usernameField = (value) => field('username', 'Username', input('username', value, 'maxlength="150" autocomplete="off"'), { required: true, wide: true });

/** A new eLORA login: choose the client, then one of its machines if it is for a machine. The IDs come from the Equipment Register and are only shown. */
async function openAdd(vault, done) {
  const clients = await vault.guard(get('/api/vault/clients'));
  // Written out one by one to keep the order by name; an object would sort the numeric ids.
  const clientOptions = '<option value="">Choose client</option>' +
    clients.map((c) => `<option value="${c.id}">${esc(`${c.name} (${c.code})`)}</option>`).join('');
  modal({
    title: 'Add credential',
    body: field('clientId', 'Client', select('clientId', clientOptions), { required: true, wide: true }) +
      field('equipmentId', 'Machine', select('equipmentId', '<option value="">Choose a client first</option>', 'disabled'), { wide: true }) +
      '<div class="wide" data-ids></div>' + usernameField('') + passwordField('Password'),
    submit: 'Save',
    onSubmit: async (values) => {
      if (!values.clientId) refuse('clientId', 'Choose the client');
      await vault.guard(post('/api/vault/credentials', {
        clientId: Number(values.clientId), equipmentId: values.equipmentId ? Number(values.equipmentId) : null,
        username: values.username, password: typedPassword()
      }));
      toast('Saved');
      done();
    }
  });

  const form = document.querySelector('#modal form');
  const client = form.querySelector('[name=clientId]');
  const machine = form.querySelector('[name=equipmentId]');
  const shownIds = form.querySelector('[data-ids]');
  let details = null;
  const showIds = () => {
    const m = details.machines.find((x) => x.id === Number(machine.value));
    shownIds.innerHTML = facts([['eLORA institute ID', details.eloraInstituteId],
      ...(m ? [['AERB equipment ID', m.aerbEquipmentId], ['Licence / registration no.', m.licenceRegNo]] : [])]);
  };
  machine.addEventListener('change', showIds);
  client.addEventListener('change', async () => {
    const chosen = client.value;
    machine.disabled = true;
    machine.innerHTML = '<option value="">Choose a client first</option>';
    shownIds.innerHTML = '';
    if (!chosen) return;
    let answer;
    try {
      answer = await vault.guard(get(`/api/vault/clients/${chosen}`));
    } catch (error) {
      toast(error.message, 'bad');
      return;
    }
    // Another client may have been chosen while this one was loading.
    if (client.value !== chosen) return;
    details = answer;
    machine.innerHTML = '<option value="">No machine (client login)</option>' +
      details.machines.map((m) => `<option value="${m.id}">${esc(`${machineName(m)} · ${m.serialNo}`)}</option>`).join('');
    machine.disabled = false;
    showIds();
  });
}

function openUsername(vault, c, done) {
  modal({
    title: 'Update username',
    body: usernameField(c.username),
    submit: 'Save',
    onSubmit: async (values) => {
      await vault.guard(put(`/api/vault/credentials/${c.id}/username`, { username: values.username }));
      toast('Username updated');
      done();
    }
  });
}

function openPassword(vault, c, done) {
  modal({
    title: `Update password of ${c.username}`,
    body: passwordField('New password'),
    submit: 'Update password',
    onSubmit: async () => {
      const password = typedPassword();
      if (!password) refuse('password', 'Enter the new password');
      await vault.guard(put(`/api/vault/credentials/${c.id}/password`, { password }));
      toast('Password updated');
      done();
    }
  });
}
