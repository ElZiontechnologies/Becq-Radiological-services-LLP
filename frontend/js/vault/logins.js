// What is inside the open vault: clients, their machines with the registration IDs, and the portal logins.

import { MODALITIES, debounce, empty, esc, facts, field, fmtTime, get, input, modal, onClick, options, pager, post, put, query, searchBox, select, skeleton, textarea, toast } from '../core.js';
import { del } from './index.js';

const PORTALS = { AERB_ELORA: 'AERB eLORA', EMAIL: 'Email', PACS_RIS: 'PACS / RIS', HIS: 'HIS', VENDOR: 'Vendor portal', OTHER: 'Other' };

/** The searchable client list. vault = { guard, canEdit } */
export function showClients(host, vault, search = { q: '', page: 1 }) {
  host.innerHTML = `<div class="filters">${searchBox('Search client name, serial number or registration ID', search.q)}</div><div data-list>${skeleton(4)}</div>`;
  const list = host.querySelector('[data-list]');
  let latest = 0;
  const load = async () => {
    const mine = ++latest;
    let result;
    try {
      result = await vault.guard(get('/api/vault/clients' + query(search)));
    } catch (error) {
      list.innerHTML = empty(error.message);
      return;
    }
    // A slower, older search must not replace a newer one.
    if (mine !== latest) return;
    search.page = result.page;
    list.innerHTML = result.items.length
      ? `<ul class="vault-clients">${result.items.map((c) => `<li><button data-client="${c.id}"><span><b>${esc(c.name)}</b><small>${esc(c.code)} · ${esc(c.city)}</small></span><small>${c.logins} saved</small></button></li>`).join('')}</ul>${pager(result, 'client')}`
      : empty('No clients found.');
    onClick(list, '[data-client]', (b) => showClient(host, vault, Number(b.dataset.client), search));
    onClick(list, '[data-page]', (b) => { search.page += Number(b.dataset.page); load(); });
  };
  const type = debounce(load);
  host.querySelector('[data-search]').addEventListener('input', (e) => { search.q = e.target.value.trim(); search.page = 1; type(); });
  load();
}

async function showClient(host, vault, clientId, search) {
  host.innerHTML = skeleton(5);
  let data;
  try {
    data = await vault.guard(get(`/api/vault/clients/${clientId}`));
  } catch (error) {
    host.innerHTML = empty(error.message);
    return;
  }
  const { client, machines, credentials } = data;
  const reload = () => showClient(host, vault, clientId, search);
  const block = (title, ids, equipmentId) => `<section class="vault-card vault-block"><div class="vault-head"><h3>${esc(title)}</h3>
    ${vault.canEdit ? `<button class="btn sm" data-add="${equipmentId ?? ''}">Add password</button>` : ''}</div>
    ${facts(ids)}${credentials.filter((c) => c.equipmentId === equipmentId).map((c) => row(c, vault.canEdit)).join('')}</section>`;
  host.innerHTML = `<div class="vault-head"><div><h3>${esc(client.name)}</h3><p class="vault-sub">${esc(client.code)} · ${esc(client.city)}</p></div>
    <button class="btn sm" data-back>Back to clients</button></div>` +
    block('Client logins', [['eLORA institute ID', client.eloraInstituteId]], null) +
    machines.map((m) => block([MODALITIES[m.modality] || m.modality, [m.make, m.model].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
      [['Serial number', m.serialNo], ['AERB equipment ID', m.aerbEquipmentId], ['Licence / registration no.', m.licenceRegNo]], m.id)).join('');

  onClick(host, '[data-back]', () => showClients(host, vault, search));
  onClick(host, '[data-add]', (b) => openForm(vault, { clientId, equipmentId: b.dataset.add ? Number(b.dataset.add) : null }, null, reload));
  onClick(host, '[data-edit]', (b) => openForm(vault, {}, credentials.find((c) => c.id === Number(b.dataset.edit)), reload));
  onClick(host, '[data-delete]', async (b) => {
    const c = credentials.find((x) => x.id === Number(b.dataset.delete));
    if (!confirm(`Delete the ${PORTALS[c.portal]} login ${c.username}? This can't be undone.`)) return;
    try {
      await vault.guard(del(`/api/vault/credentials/${c.id}`));
      reload();
    } catch (error) {
      toast(error.message, 'bad');
    }
  });
}

const row = (c, canEdit) => `<div class="vault-login">
  <div><b>${esc(PORTALS[c.portal])}</b>${/^https?:\/\//i.test(c.loginUrl || '') ? `<small><a href="${esc(c.loginUrl)}" target="_blank" rel="noopener noreferrer">${esc(c.loginUrl)}</a></small>` : ''}</div>
  <div>${esc(c.username)}${c.notes ? `<small>${esc(c.notes)}</small>` : ''}</div>
  <div>••••••••<small>Changed ${esc(fmtTime(c.passwordChangedAt))}</small></div>
  <div class="vault-actions">${canEdit ? `<button class="btn sm" data-edit="${c.id}">Edit</button><button class="btn sm" data-delete="${c.id}">Delete</button>` : ''}</div></div>`;

function openForm(vault, owner, c, done) {
  const v = c || {};
  modal({
    title: c ? 'Edit login' : 'Add password',
    body: field('portal', 'Portal', select('portal', options(PORTALS, v.portal, 'Choose portal')), { required: true, wide: true }) +
      field('loginUrl', 'Login URL', input('loginUrl', v.loginUrl || '', 'maxlength="300" inputmode="url"'), { wide: true }) +
      field('username', 'Username', input('username', v.username || '', 'maxlength="150" autocomplete="off"'), { required: true, wide: true }) +
      field('password', c ? 'New password (blank keeps the saved one)' : 'Password', input('password', '', 'type="password" maxlength="200" autocomplete="new-password"'), { required: !c, wide: true }) +
      field('notes', 'Notes', textarea('notes', v.notes || '', 'rows="2" maxlength="500"'), { wide: true }),
    submit: 'Save',
    onSubmit: async (values) => {
      // Read from the input itself: formValues trims, and a password is saved exactly as typed.
      const body = { ...values, ...owner, password: document.querySelector('#f-password').value };
      await vault.guard(c ? put(`/api/vault/credentials/${c.id}`, body) : post('/api/vault/credentials', body));
      toast('Saved');
      done();
    }
  });
}
