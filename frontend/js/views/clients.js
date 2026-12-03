/* Client Dashboard: list, form and the client page ("Client 360"). */
import {
  $, $$, CLIENT_TYPES, HEALTH, NABH, STATES, ago, badge, busy, can, daysBetween, debounce, empty, esc, facts, field,
  fmtDate, formValues, get, icon, input, modal, onClick, options, pageHead, pager, plural, post, put, query, reasonField, refuse, requireReason,
  searchBox, select, table, textarea, toast, today, undoToast, warning
} from '../core.js';
import { parseCells } from '../cells.js';
import { hospitalTimeline } from './client-timeline.js';
import { download, fetchAll, listTools, resizableColumns, wireListTools } from './datatable.js';
import { HEALTH_TONE, addressOf, countsOf, healthOf, initials, joined, mailLink, nabhOf, primaryContact, rsoOf, telLink } from '../domain.js';
import { clientScan, qrBox } from '../qr.js';
import { clientScanPage } from './scan.js';
import { allowed, bundleCards, filterList, load, wireBundles } from './shared.js';
import { onSave, previewLines, ring, studio, studioForm } from './studio.js';

export function clientsPage(box, { params, query: q }) {
  const [id, action] = params;
  if (id === 'new') return load(box, () => formPage(box, null));
  if (id === 'import') return importPage(box);
  if (id && action === 'edit') return load(box, async () => formPage(box, await get(`/api/clients/${encodeURIComponent(id)}`)));
  if (id && action === 'scan') return clientScanPage(box, id);
  if (id) return load(box, () => clientPage(box, id));
  return listPage(box, q);
}

/* ---------- List ---------- */

/** The three row actions: edit, the hospital's portal logins (Password Management), delete. */
const ACTION_ICONS = {
  edit: '<path d="M11 2.5 13.5 5 6 12.5 3 13l.5-3z"/><path d="m9.5 4 2.5 2.5"/>',
  login: '<circle cx="5.5" cy="10.5" r="3"/><path d="m7.6 8.4 6-6M11 5l2 2M12.5 3.5l1.5 1.5"/>',
  delete: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4"/>',
  more: '<circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/>'
};
const actionIcon = (name) => `<svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ACTION_ICONS[name]}</svg>`;

function listPage(box, q) {
  // Active and inactive clients are both listed; an inactive one says so under its name.
  const state = { q: q.get('q') || '', type: q.get('type') || '', active: '', page: Number(q.get('page')) || 1 };
  const edit = can.editClients();
  box.innerHTML = pageHead('Client Dashboard', edit ? '<a class="btn pri" href="#client-dashboard/new" data-new>+ New client</a>' : '') +
    `<div class="filters">
      ${searchBox('Search name, city, GSTIN or eLORA ID  ( / )', state.q)}
      <select data-f="type" aria-label="Type">${options(CLIENT_TYPES, state.type, 'All types')}</select>
      ${edit ? '<a class="btn" href="#client-dashboard/import" data-import>Import</a>' : ''}
      ${listTools(can.exportClients())}
    </div><div data-list></div>`;

  const drawList = (list, r) => {
    if (!r.items.length) {
      const filtered = state.q || state.type;
      list.innerHTML = empty(filtered ? 'No client matches these filters' : 'No clients yet',
        !filtered && edit ? '<a class="btn pri" href="#client-dashboard/new">Add the first client</a>' : '');
      return;
    }
    list.innerHTML = `<div class="wide-list">${table(['Client name', 'Address', 'Licensee', 'Contact', 'Email', 'Ins. eLORA ID',
      'Units', 'Valid upto', ...(edit ? ['Actions'] : [])], r.items.map((c, i) => `<tr data-client-id="${c.id}">
      <td><a href="#client-dashboard/${c.id}"><b>${esc(c.name)}</b></a><small>${esc(CLIENT_TYPES[c.type])}${c.active ? '' : ' · inactive'}</small></td>
      <td>${esc(joined([c.city, c.state], ', ') || '–')}</td>
      <td>${esc(c.rsoName || '–')}</td>
      <td class="nw">${c.contactName || c.contactPhone ? `${esc(c.contactName || '–')}<small>${telLink(c.contactPhone)}</small>` : '–'}</td>
      <td>${mailLink(c.contactEmail)}</td>
      <td class="nw">${esc(c.eloraInstituteId || '–')}</td>
      <td class="num">${c.machines}</td>
      <td class="nw">${validUpto(c)}</td>${edit ? `<td class="act-cell">${rowActions(c, i)}</td>` : ''}</tr>`))}</div>` +
      pager(r, 'client');
    resizableColumns(list, 'clients');
    if (edit) wireRowActions(list, r.items, refresh);
  };
  const refresh = filterList(box, {
    state,
    path: 'client-dashboard',
    url: '/api/clients',
    address: () => ({ ...state, active: '', page: state.page > 1 ? state.page : '' }),
    draw: drawList
  });
  wireListTools($('.filters', box), {
    exportAs: async (kind) => {
      const filters = { ...state, page: '' };
      if (kind === 'csv') {
        // The server writes the client CSV, with its own guard against formulas.
        const link = document.createElement('a');
        link.href = '/api/clients/export.csv' + query(filters);
        link.download = '';
        link.click();
      } else {
        download('becq-clients', 'json', [], await fetchAll('/api/clients', filters));
      }
    }
  });
}

/** The earliest date a machine's QA runs out: the hospital is covered until then. */
const validUpto = (c) => {
  if (!c.machines) return '–';
  return c.earliestDue ? fmtDate(c.earliestDue) : 'No QA on record';
};

/** "⋯" opens three round icons that spring out one after another: edit, logins, delete. */
const rowActions = (c, i) => `<div class="row-act">
  <button type="button" class="ra-more" data-more="${i}" aria-expanded="false" aria-label="Actions for ${esc(c.name)}" title="Actions">${actionIcon('more')}</button>
  <div class="ra-icons" role="group" aria-label="Actions for ${esc(c.name)}">
    <a class="ra-btn" href="#client-dashboard/${c.id}/edit" title="Edit" aria-label="Edit ${esc(c.name)}">${actionIcon('edit')}</a>
    <a class="ra-btn" href="#password-management?client=${c.id}" title="Username and password" aria-label="Username and password of ${esc(c.name)}">${actionIcon('login')}</a>
    <button type="button" class="ra-btn bad" data-delete="${i}" title="Delete" aria-label="Delete ${esc(c.name)}">${actionIcon('delete')}</button>
  </div></div>`;

function wireRowActions(list, rows, refresh) {
  const closeAll = (except) => $$('.row-act.open', list).forEach((a) => {
    if (a === except) return;
    a.classList.remove('open');
    $('.ra-more', a).setAttribute('aria-expanded', 'false');
  });
  onClick(list, '[data-more]', (b) => {
    const box = b.closest('.row-act');
    const opening = !box.classList.contains('open');
    closeAll(box);
    box.classList.toggle('open', opening);
    b.setAttribute('aria-expanded', String(opening));
    if (opening) $('.ra-btn', box).focus();
  });
  onClick(list, '[data-delete]', (b) => { closeAll(); deleteClient(rows[Number(b.dataset.delete)], refresh); });
  // Esc or a click elsewhere folds the icons back. The list box stays across redraws, so this is wired once.
  if (list.dataset.actions) return;
  list.dataset.actions = '1';
  list.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
  const outside = (e) => {
    if (!list.isConnected) { document.removeEventListener('click', outside); return; }
    if (!e.target.closest('.row-act')) closeAll();
  };
  document.addEventListener('click', outside);
}

/**
 * Delete, as GitHub deletes a repository: the person types the client's name. The server refuses a client that has
 * machines or requests (it should be made inactive), so no history is ever lost.
 */
function deleteClient(c, refresh) {
  const blocked = c.machines > 0;
  modal({
    title: `Delete ${c.name}`, submit: 'Delete this client', danger: true,
    body: `${warning(blocked ? `${c.name} has ${plural(c.machines, 'machine')}. A client with machines or requests can't be deleted; mark it inactive instead.`
      : 'This deletes the client, its contacts and its timeline notes. It can\'t be undone. A client with requests can\'t be deleted.')}
      ${field('confirm', `To confirm, type "${esc(c.name)}"`, input('confirm', '', 'autocomplete="off" spellcheck="false"'), { required: true })}`,
    onSubmit: async ({ confirm }) => {
      if ((confirm || '') !== c.name) refuse('confirm', 'Type the client\'s name exactly as shown');
      await post(`/api/clients/${c.id}/delete`, { confirm });
      toast(`${c.name} deleted`);
      await refresh();
    }
  });
  const dialog = $('#modal form');
  const go = $('.btn.pri', dialog);
  const typed = dialog.elements.confirm;
  // Like GitHub: the button wakes up only when the name is typed exactly.
  const sync = () => { go.disabled = typed.value !== c.name; };
  typed.addEventListener('input', sync);
  sync();
}

/* ---------- Import from Excel ---------- */

const CLIENT_SAMPLE = 'Hospital name\tType\tAddress\tCity\tDistrict\tState\tPincode\tGSTIN\tLicensee\tIns. eLORA No.\tContact person\tCon. per. Mobile No.\tCon. per. Mail ID\n' +
  'Sample Ortho Clinic\tHospital\t5, Main Road\tSalem\tSalem\tTamil Nadu\t636007\t\tDr. A. Kumar\tTN-99001\tRavi S\t9876500001\travi@sample.example\n' +
  'Sample Scan Centre\tScan centre\t\tErode\tErode\tTamil Nadu\t6380\t\t\t\tPriya\t9876500002\t';

/**
 * Clients from Excel: paste the cells (or a CSV), Check runs every row through the client form's own rules without
 * saving, and Import saves only the rows that were ready. The eLORA sheet's headings are understood.
 */
function importPage(box) {
  if (!allowed(box, can.editClients(), 'import clients')) return;
  box.innerHTML = pageHead('Import clients', '<a class="btn" href="#client-dashboard">Back</a>') +
    `<ol class="steps"><li class="on">1 Paste or upload</li><li>2 Check</li><li>3 Import</li></ol>
    <p class="sub">Copy the cells from Excel with the heading row and paste them here, or choose a CSV file. Columns: Hospital name, Type, Phone, Email, Address, City, District, State, Pincode, GSTIN, Licensee, Ins. eLORA No., Contact person, Designation, Con. per. Mobile No., Con. per. Mail ID. Name, City and State are needed.</p>
    <textarea class="paste" data-text rows="8" aria-label="Cells to import" spellcheck="false"></textarea>
    <div class="actions"><label class="btn">Choose CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv" hidden data-file></label><button class="btn" data-sample>Use sample rows</button><button class="btn pri" data-check>Check</button></div><div data-result></div>`;
  const text = $('[data-text]', box);
  const result = $('[data-result]', box);
  const step = (n) => $$('.steps li', box).forEach((li, i) => li.classList.toggle('on', i < n));
  const clear = () => { result.innerHTML = ''; step(1); };
  text.addEventListener('input', clear);
  $('[data-sample]', box).addEventListener('click', () => { text.value = CLIENT_SAMPLE; clear(); });
  $('[data-file]', box).addEventListener('change', async (e) => {
    const [file] = e.target.files;
    if (file) { text.value = await file.text(); clear(); }
    e.target.value = '';
  });
  $('[data-check]', box).addEventListener('click', (e) => busy(e.target, async () => {
    const rows = parseCells(text.value);
    if (!rows.length) refuse(null, 'Paste a heading row and at least one client');
    const checked = await post('/api/clients/import', { rows, dryRun: true });
    step(2);
    draw(checked, rows);
  }));

  function draw(checked, rows) {
    result.innerHTML = `<p><b>${plural(checked.valid, 'row')} ready</b>${checked.invalid ? ` · ${checked.invalid} with a problem, which will be left out` : ''}</p>` +
      table(['Row', 'Result', 'Client name', 'City'], checked.rows.map((r) => `<tr><td>${r.row}</td><td>${r.ok ? badge('Ready', 'green', 'check') : badge(r.error, 'red long', 'close')}</td><td>${esc(r.name || '–')}</td><td>${esc(r.city || '–')}</td></tr>`)) +
      `<div class="actions"><button class="btn pri" data-import ${checked.valid ? '' : 'disabled'}>Import ${plural(checked.valid, 'ready row')}</button></div>`;
    $('[data-import]', result).addEventListener('click', (e) => busy(e.target, async () => {
      const ready = rows.filter((_, i) => checked.rows[i].ok);
      const saved = await post('/api/clients/import', { rows: ready, dryRun: false });
      step(3);
      const failed = saved.rows.filter((r) => !r.ok);
      result.innerHTML = `<div class="note ${failed.length ? 'amber' : 'green'}"><b>${plural(saved.imported, 'client')} imported.</b> ${failed.map((r) => `${esc(r.name)}: ${esc(r.error)}`).join(' · ')} <a href="#client-dashboard">Open the Client Dashboard</a></div>`;
      toast(`${plural(saved.imported, 'client')} imported`);
    }));
  }
}

/* ---------- Form ---------- */

const PROFILE = [['phone', 'phone'], ['email', 'email'], ['address', 'address'], ['pin', 'PIN'], ['gstin', 'GSTIN'], ['eloraInstituteId', 'eLORA ID'],
  ['rsoName', 'RSO name'], ['rsoApprovalNo', 'RSO approval no.']];

/** How complete a client's details are, and what is missing. */
function profile(c, hasPrimary) {
  const wanted = PROFILE.map(([k, l]) => [!!c[k], l]);
  wanted.push([hasPrimary, 'primary contact']);
  if (c.nabhStatus === 'ACCREDITED') wanted.push([!!c.nabhNo, 'NABH no.'], [!!c.nabhValidUntil, 'NABH valid until']);
  const missing = wanted.filter(([ok]) => !ok).map(([, l]) => l);
  return { percent: Math.round(100 * (wanted.length - missing.length) / wanted.length), missing };
}

function formPage(box, client) {
  if (!allowed(box, can.editClients(), 'change clients')) return;
  const c = client || { type: 'HOSPITAL', state: 'Tamil Nadu', nabhStatus: 'NOT_ACCREDITED', contacts: [] };
  const back = client ? `#client-dashboard/${client.id}` : '#client-dashboard';
  const stateOptions = Object.values(STATES).sort().map((s) => `<option${s === c.state ? ' selected' : ''}>${esc(s)}</option>`).join('');
  box.innerHTML = studioForm(`
    <div class="meter"><progress max="100" value="0"></progress><span data-meter></span></div>
    <fieldset><legend>Basic</legend>
      ${field('name', 'Name', input('name', c.name, 'maxlength="150" autocomplete="off"'), { two: true, required: true })}
      ${field('type', 'Type', select('type', options(CLIENT_TYPES, c.type)), { required: true })}
      <div class="similar wide" data-similar></div>
      ${field('phone', 'Phone', input('phone', c.phone, 'maxlength="20" inputmode="tel"'))}
      ${field('email', 'Email', input('email', c.email, 'type="email" maxlength="150"'))}
      ${field('gstin', 'GSTIN', input('gstin', c.gstin, 'maxlength="15" class="upper" autocomplete="off" spellcheck="false"'), { hint: 'The first two digits choose the state' })}
      ${field('address', 'Address', textarea('address', c.address, 'rows="1" maxlength="500"'), { two: true })}
      ${field('pin', 'PIN', input('pin', c.pin, 'maxlength="6" inputmode="numeric"'), { hint: 'Fills city, district and state' })}
      ${field('city', 'City', input('city', c.city, 'maxlength="80"'), { required: true })}
      ${field('district', 'District', input('district', c.district, 'maxlength="80"'))}
      ${field('state', 'State', select('state', stateOptions), { required: true })}
    </fieldset>
    <fieldset><legend>Regulatory</legend>
      ${field('eloraInstituteId', 'eLORA institute ID', input('eloraInstituteId', c.eloraInstituteId, 'maxlength="40"'))}
      ${field('rsoName', 'RSO name', input('rsoName', c.rsoName, 'maxlength="120"'))}
      ${field('rsoApprovalNo', 'RSO approval no.', input('rsoApprovalNo', c.rsoApprovalNo, 'maxlength="60"'))}
      ${field('nabhStatus', 'NABH status', select('nabhStatus', options(NABH, c.nabhStatus)))}
      ${field('nabhNo', 'NABH number', input('nabhNo', c.nabhNo, 'maxlength="60"'))}
      ${field('nabhValidUntil', 'NABH valid until', input('nabhValidUntil', c.nabhValidUntil, 'type="date"'))}
      ${field('nabhNextAssessment', 'Next NABH assessment', input('nabhNextAssessment', c.nabhNextAssessment, 'type="date"'))}
    </fieldset>
    <fieldset data-field="contacts"><legend>Contacts</legend><div class="wide" data-contacts></div>
      <div class="wide"><button type="button" class="btn sm" data-add-contact>+ Add contact</button></div><div class="err wide" role="alert"></div></fieldset>`, client ? 'Save changes' : 'Save client', back);

  const form = $('form', box);
  const contactsBox = $('[data-contacts]', form);
  const addContact = (k = {}) => {
    const row = document.createElement('div');
    row.className = 'contact-row';
    if (k.id) row.dataset.id = k.id;
    row.innerHTML = `<input data-k="name" placeholder="Name *" aria-label="Contact name" maxlength="120" value="${esc(k.name)}">
      <input data-k="designation" placeholder="Designation" aria-label="Designation" maxlength="80" value="${esc(k.designation)}">
      <input data-k="phone" placeholder="Phone" aria-label="Contact phone" maxlength="20" inputmode="tel" value="${esc(k.phone)}">
      <input data-k="email" placeholder="Email" aria-label="Contact email" type="email" maxlength="150" value="${esc(k.email)}">
      <label class="check"><input type="radio" name="primary" ${k.isPrimary ? 'checked' : ''}> Primary</label>
      <button type="button" class="btn ghost sm" aria-label="Remove contact">${icon('close')}</button>`;
    $('button', row).addEventListener('click', () => { row.remove(); changed(); });
    contactsBox.append(row);
  };
  // Values set from script do not fire events; the meter and the preview listen for this one.
  const changed = () => form.dispatchEvent(new Event('change'));
  const contacts = () => $$('.contact-row', contactsBox).map((row) => ({
    ...Object.fromEntries($$('[data-k]', row).map((i) => [i.dataset.k, i.value.trim() || null])),
    isPrimary: $('[name=primary]', row).checked,
    id: Number(row.dataset.id) || null
  })).filter((k) => k.name || k.designation || k.phone || k.email);
  const meter = () => {
    const p = profile(formValues(form), contacts().some((k) => k.name));
    $('.meter progress', form).value = p.percent;
    $('[data-meter]', form).textContent = `Profile ${p.percent}% complete` + (p.missing.length ? ` · missing: ${p.missing.join(', ')}` : '');
  };

  (c.contacts.length ? c.contacts : [{}]).forEach(addContact);
  $('[data-add-contact]', form).addEventListener('click', () => { addContact(); meter(); });
  form.addEventListener('input', meter);
  form.addEventListener('change', meter);
  meter();

  const nabhFields = ['nabhNo', 'nabhValidUntil', 'nabhNextAssessment'].map((name) => $(`[data-field="${name}"]`, form));
  const nabh = () => nabhFields.forEach((f) => { f.hidden = form.elements.nabhStatus.value === 'NOT_ACCREDITED'; });
  form.elements.nabhStatus.addEventListener('change', nabh);
  nabh();

  form.elements.gstin.addEventListener('input', () => {
    const state = STATES[form.elements.gstin.value.trim().slice(0, 2)];
    if (state) form.elements.state.value = state;
    changed();
  });

  form.elements.pin.addEventListener('input', async () => {
    const pin = form.elements.pin.value.trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) return;
    let found;
    try { found = (await get(`/api/pincodes/${pin}`)).items; } catch (_) { return; /* only a convenience */ }
    if (!found.length || form.elements.pin.value.trim() !== pin) return;
    const { district, state } = found[0];
    if (!form.elements.city.value.trim()) form.elements.city.value = district;
    form.elements.district.value = district;
    const known = Object.values(STATES).find((s) => s.toLowerCase() === state.toLowerCase());
    if (known) form.elements.state.value = known;
    changed();
  });

  const similar = $('[data-similar]', form);
  form.elements.name.addEventListener('input', debounce(async () => {
    const name = form.elements.name.value.trim();
    let found = [];
    if (name.length >= 3) {
      try { found = (await get('/api/clients/similar' + query({ name }))).items; } catch (_) { /* only a hint */ }
    }
    if (form.elements.name.value.trim() !== name) return;
    found = found.filter((s) => !client || s.id !== client.id);
    similar.innerHTML = found.length ? 'Did you mean ' + found.map((s) => `<a href="#client-dashboard/${s.id}" target="_blank" rel="noopener">${esc(s.name)} (${esc(s.city)})</a>`).join(', ') + '?' : '';
  }, 300));

  onSave(form, {
    path: 'client-dashboard',
    save: (values) => {
      const body = { ...values, contacts: contacts() };
      return client ? put(`/api/clients/${client.id}`, body) : post('/api/clients', body);
    },
    done: (saved) => client ? 'Changes saved' : `Client ${saved.clientCode} added`
  });
  const v = form.elements;
  studio(box, {
    eyebrow: client ? client.clientCode : 'Client Dashboard',
    title: client ? `Edit ${client.name}` : 'New client',
    back,
    side: $('.meter', form),
    preview: () => {
      const name = v.name.value.trim();
      const primary = contacts().find((k) => k.isPrimary) || contacts()[0];
      const p = profile(formValues(form), contacts().some((k) => k.name));
      return `<div class="pv-head"><span class="pv-mark">${esc(initials(name))}</span>${ring(p.percent, `Profile ${p.percent}% complete`)}</div>
        <b class="pv-name">${esc(name || 'Client name')}</b><span class="pv-sub">${esc(CLIENT_TYPES[v.type.value])}${v.city.value.trim() ? ' · ' + esc(v.city.value.trim()) : ''}</span>
        ${previewLines([['State', v.state.value], ['Phone', v.phone.value.trim()], ['GSTIN', v.gstin.value.trim().toUpperCase()], ['eLORA ID', v.eloraInstituteId.value.trim()], ['Primary contact', primary && primary.name], ['NABH', NABH[v.nabhStatus.value]]])}`;
    }
  });
  form.elements.name.focus();
}

/* ---------- Client 360 ---------- */

async function clientPage(box, id) {
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  const bundles = c.active ? (await get('/api/equipment/bundles' + query({ clientId: c.id, days: 30 }))).items : [];
  const primary = primaryContact(c);
  const p = profile(c, !!primary);
  const k = c.cards;
  const health = healthOf(k);
  const actions = [
    can.editRequests() && c.active ? `<a class="btn" href="#service/new?client=${c.id}">+ New request</a>` : '',
    can.editEquipment() && c.active ? `<a class="btn" href="#equipment-register/new?client=${c.id}">+ Add machine</a>` : '',
    can.editClients() ? `<a class="btn" href="#client-dashboard/${c.id}/edit">Edit</a>` : '',
    can.editClients() ? (c.active ? '<button class="btn" data-off>Mark inactive</button>' : '<button class="btn pri" data-on>Reactivate</button>') : ''
  ].join('');
  const edited = c.lastEdited ? ` · Last edited by ${esc(c.lastEdited.by || 'a former user')} · ${esc(ago(c.lastEdited.at))}` : '';

  box.innerHTML = pageHead(`${esc(c.name)} ${badge(HEALTH[health], HEALTH_TONE[health])}${c.active ? '' : ' ' + badge('Inactive')}`, actions,
    `${esc(c.clientCode)} · ${esc(CLIENT_TYPES[c.type])} · ${esc(c.city)}, ${esc(c.state)}${edited}`) +
    (c.active ? '' : `<div class="note">Inactive: ${esc(c.inactiveReason)}</div>`) + nabhNote(c) +
    (bundles.length ? `<div class="note blue"><b>${icon('spark')}One visit can cover ${plural(bundles[0].machines.length, 'machine')}</b>${bundleCards(bundles)}</div>` : '') +
    `<div class="strip cards">
      <div class="stat ${k.overdue ? 'red' : k.dueSoon ? 'amber' : ''}"><b data-count="${k.equipment}">${k.equipment}</b><span>${countsOf(k, 'Equipment')}</span></div>
      <div class="stat"><b data-count="${k.openRequests}">${k.openRequests}</b><span>Open requests</span></div>
      <div class="stat" title="${esc(p.missing.length ? 'Missing: ' + p.missing.join(', ') : 'Nothing missing')}"><b data-count="${p.percent}">${p.percent}<i class="unit">%</i></b><span>Profile complete</span></div>
      <div class="stat soon"><b>–</b><span>Reports issued · coming soon</span></div>
      ${'outstanding' in c ? `<div class="stat ${c.outstanding === null ? 'soon' : ''}"><b>${c.outstanding === null ? '–' : '₹' + esc(Number(c.outstanding).toLocaleString('en-IN'))}</b><span>Outstanding${c.outstanding === null ? ' · coming soon' : ''}</span></div>` : ''}
    </div>` +
    '<div class="split"><div>' + facts([['Primary contact', primary && joined([primary.name, primary.designation, primary.phone])], ['Phone', c.phone], ['Email', c.email],
      ['GSTIN', c.gstin], ['eLORA ID', c.eloraInstituteId], ['RSO', rsoOf(c)], ['NABH', nabhOf(c)], ['Address', addressOf(c)]]) +
      `<div data-line></div></div>${qrBox(clientScan(c.id), `#client-dashboard/${c.id}/scan`)}</div>`;

  wireBundles(box, bundles);
  hospitalTimeline($('[data-line]', box), c);

  const reload = () => { if (box.isConnected) load(box, () => clientPage(box, id)); };
  onClick(box, '[data-off]', () => modal({
    title: `Mark ${c.name} inactive`, submit: 'Mark inactive', danger: true,
    body: '<p class="sub">It leaves the due lists and can\'t get new machines or requests. Its history stays.</p>' + (k.openRequests ? warning(`${plural(k.openRequests, 'request')} ${k.openRequests === 1 ? 'is' : 'are'} still open. Finish or cancel ${k.openRequests === 1 ? 'it' : 'them'} first.`) : '') + reasonField(300),
    onSubmit: ({ reason }) => {
      requireReason(reason, 5);
      undoToast(`${c.name} marked inactive`, async (how) => {
        await post(`/api/clients/${c.id}/deactivate`, { reason }, how);
        reload();
      });
    }
  }));
  onClick(box, '[data-on]', (button) => busy(button, async () => {
    await post(`/api/clients/${c.id}/reactivate`);
    toast(`${c.name} is active again`);
    reload();
  }));
}

function nabhNote(c) {
  if (!c.nabhNextAssessment || c.nabhStatus === 'NOT_ACCREDITED') return '';
  const days = daysBetween(today(), c.nabhNextAssessment);
  if (days < 0) return '';
  const due = c.nabhMachinesDue;
  return `<div class="note ${due ? 'amber' : 'green'}">${icon('shield')}NABH assessment ${days === 0 ? 'today' : 'in ' + plural(days, 'day')} (${fmtDate(c.nabhNextAssessment)}) · ${due ? `${plural(due, 'machine')} ${due === 1 ? 'needs' : 'need'} QA before that` : 'all machines stay valid until then'}</div>`;
}
