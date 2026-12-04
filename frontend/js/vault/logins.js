// What is inside the open vault: the table of saved logins, and adding or changing one.

import { MODALITIES, debounce, esc, facts, field, get, input, modal, onClick, options, post, put, query, refuse, searchBox, select, skeleton, textarea, toast } from '../core.js';
import { growingList } from '../compliance/list.js';
import { rowMenu } from '../compliance/menu.js';
import { del } from './index.js';

const PORTALS = { AERB_ELORA: 'AERB eLORA', PACS_RIS: 'PACS / RIS' };
const SHOWN_FOR_MS = 10000;
const HIDDEN = '••••••••';
const HEADS = ['S.No', 'Client', 'Machine', 'Registration IDs', 'Portal', 'Username', 'Password', ''];

const machineName = (m) => [MODALITIES[m.modality] || m.modality, [m.make, m.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
const ids = (pairs) => pairs.filter(([, v]) => v).map(([k, v]) => `<small>${k}: ${esc(v)}</small>`).join('') || '–';
const portal = (c) => `${esc(PORTALS[c.portal])}${/^https?:\/\//i.test(c.loginUrl || '') ? `<small><a href="${esc(c.loginUrl)}" target="_blank" rel="noopener noreferrer">Open site</a></small>` : ''}`;
const secret = (c) => `<span class="vault-secret"><code data-secret="${c.id}">${HIDDEN}</code>
  <button class="btn sm" data-show="${c.id}">Show</button></span>`;
/** The three-dot menu of a login. Everyone with the vault open may copy; only an Admin changes anything. */
const manage = (c, vault) => rowMenu(`<button data-copy="${c.id}">Copy password</button>${vault.canEdit
  ? `<button data-edit="${c.id}">Edit</button><button data-reset="${c.id}">Reset password</button><button class="co-danger" data-delete="${c.id}">Delete</button>` : ''}`);

const row = (c, vault, no) => `<tr>
  <td class="num">${no}</td>
  <td>${esc(c.clientName)}</td>
  <td>${c.equipmentId ? `${esc(machineName(c))}<small>${esc(c.serialNo)}</small>` : '–'}</td>
  <td>${ids([['AERB', c.aerbEquipmentId], ['Licence', c.licenceRegNo], ['eLORA', c.eloraInstituteId]])}</td>
  <td>${portal(c)}</td>
  <td>${esc(c.username)}</td>
  <td>${secret(c)}</td>
  <td>${manage(c, vault)}</td></tr>`;

/** The searchable table of saved logins. vault = { guard, canEdit } */
export function showList(host, vault, view = { q: '', pages: 1 }) {
  host.innerHTML = `<div class="filters">${searchBox('Search client, serial number, registration ID or username', view.q)}
    ${vault.canEdit ? '<button class="btn pri" data-add>+ Add credential</button>' : ''}</div><div data-list>${skeleton(5)}</div>`;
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
  onClick(host, '[data-add]', (b) => attempt(b, () => openAdd(vault, load)));
  load();
}

async function attempt(button, work) {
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
  onClick(root, '[data-edit]', (b) => openEdit(vault, find(b.dataset.edit), reload));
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

const passwordField = (label) => field('password', label, input('password', '', 'type="password" maxlength="200" autocomplete="new-password"'), { required: true, wide: true });
// Read from the input itself: formValues trims, and a password is saved exactly as typed.
const typedPassword = () => document.querySelector('#f-password').value;

/** The fields that adding and editing share; v holds the saved values when editing. */
const loginFields = (v) =>
  field('portal', 'Portal', select('portal', options(PORTALS, v.portal, 'Choose portal')), { required: true, wide: true }) +
  field('loginUrl', 'Login URL', input('loginUrl', v.loginUrl || '', 'maxlength="300" inputmode="url"'), { wide: true }) +
  field('username', 'Username', input('username', v.username || '', 'maxlength="150" autocomplete="off"'), { required: true, wide: true });
const notesField = (v) => field('notes', 'Notes', textarea('notes', v.notes || '', 'rows="2" maxlength="500"'), { wide: true });

/** A new login: choose the client, then one of its machines if it is for a machine. The IDs are only shown. */
async function openAdd(vault, done) {
  const clients = await vault.guard(get('/api/vault/clients'));
  // Written out one by one to keep the order by name; an object would sort the numeric ids.
  const clientOptions = '<option value="">Choose client</option>' +
    clients.map((c) => `<option value="${c.id}">${esc(`${c.name} (${c.code})`)}</option>`).join('');
  modal({
    title: 'Add credential',
    body: field('clientId', 'Client', select('clientId', clientOptions), { required: true, wide: true }) +
      field('equipmentId', 'Machine', select('equipmentId', '<option value="">Choose a client first</option>', 'disabled'), { wide: true }) +
      '<div class="wide" data-ids></div>' + loginFields({}) + passwordField('Password') + notesField({}),
    submit: 'Save',
    onSubmit: async (values) => {
      if (!values.clientId) refuse('clientId', 'Choose the client');
      await vault.guard(post('/api/vault/credentials', {
        ...values, clientId: Number(values.clientId), equipmentId: values.equipmentId ? Number(values.equipmentId) : null, password: typedPassword()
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

function openEdit(vault, c, done) {
  modal({
    title: 'Edit login',
    body: loginFields(c) + notesField(c),
    submit: 'Save',
    onSubmit: async (values) => {
      await vault.guard(put(`/api/vault/credentials/${c.id}`, values));
      toast('Saved');
      done();
    }
  });
}

/** Replaces only the password; the rest of the login stays as saved. */
function openReset(vault, c, done) {
  modal({
    title: `Reset password of ${c.username}`,
    body: passwordField('New password'),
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
