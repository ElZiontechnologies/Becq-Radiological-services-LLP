/* Client Dashboard: list, form and the client page ("Client 360"). */
import {
  $, $$, CLIENT_TYPES, HEALTH, NABH, STATES, ago, badge, busy, can, comingSoon, countUp, daysBetween, debounce, del, empty, esc, facts, field,
  fmtDate, formValues, get, icon, input, modal, onClick, options, pageHead, pager, plural, post, put, query, reasonField, refuse, requireReason,
  searchBox, select, statusBadge, table, textarea, toast, today, undoToast, warning
} from '../core.js';
import { hospitalTimeline } from './client-timeline.js';
import { download, fetchAll, inlineEdit, listTools, resizableColumns, saveClient, wireListTools } from './datatable.js';
import { HEALTH_TONE, addressOf, countsOf, healthOf, initials, joined, mailLink, nabhOf, primaryContact, rsoOf, telLink } from '../domain.js';
import { clientScan, qrBox } from '../qr.js';
import { clientScanPage } from './scan.js';
import { allowed, bundleCards, filterList, load, machineTable, wireBundles } from './shared.js';
import { onSave, previewLines, ring, studio, studioForm } from './studio.js';
import { PHOTO_TYPES, dataUrl, photoUrl, shrinkPhoto } from '../widgets/photo.js';

export function clientsPage(box, { params, query: q }) {
  const [id, action] = params;
  if (id === 'new') return load(box, () => formPage(box, null));
  if (id && action === 'edit') return load(box, async () => formPage(box, await get(`/api/clients/${encodeURIComponent(id)}`)));
  if (id && action === 'scan') return clientScanPage(box, id);
  if (id) return load(box, () => clientPage(box, id));
  return listPage(box, q);
}

/* ---------- List ---------- */

function listPage(box, q) {
  const state = { q: q.get('q') || '', type: q.get('type') || '', health: q.get('health') || '', active: q.has('active') ? q.get('active') : 'true', page: Number(q.get('page')) || 1 };
  if (state.active === 'all') state.active = '';
  box.innerHTML = pageHead('Client Dashboard', can.editClients() ? '<a class="btn pri" href="#client-dashboard/new" data-new>+ New client</a>' : '') +
    `<div class="strip" data-strip>${'<div class="stat"></div>'.repeat(6)}</div>
    <div class="filters">
      ${searchBox('Search name, city, GSTIN or eLORA ID  ( / )', state.q)}
      <select data-f="type" aria-label="Type">${options(CLIENT_TYPES, state.type, 'All types')}</select>
      <select data-f="health" aria-label="QA health">${options(HEALTH, state.health, 'Any QA health')}</select>
      <select data-f="active" aria-label="Active">${options({ true: 'Active', false: 'Inactive' }, state.active, 'Active and inactive')}</select>
      ${listTools(can.exportClients())}
    </div><div data-list></div>`;

  const drawList = (list, r) => {
    if (!r.items.length) {
      const filtered = state.q || state.type || state.health;
      list.innerHTML = empty(filtered ? 'No client matches these filters' : 'No clients yet',
        !filtered && can.editClients() ? '<a class="btn pri" href="#client-dashboard/new">Add the first client</a>' : '');
      return;
    }
    list.innerHTML = `<div class="wide-list">${table(['Client name', 'Address', 'Licensee', 'Contact', 'Email', 'Ins. eLORA ID',
      'No. of machines', 'Valid upto', 'Status'], r.items.map((c, i) => `<tr data-client-id="${c.id}">
      <td data-edit="name" data-row="${i}"><a href="#client-dashboard/${c.id}"><b>${esc(c.name)}</b></a><small>${esc(CLIENT_TYPES[c.type])}</small></td>
      <td data-edit="address" data-row="${i}">${esc(joined([c.city, c.state], ', ') || '–')}</td>
      <td data-edit="licensee" data-row="${i}">${esc(c.rsoName || '–')}</td>
      <td class="nw" data-edit="contact" data-row="${i}">${c.contactName || c.contactPhone ? `${esc(c.contactName || '–')}<small>${telLink(c.contactPhone)}</small>` : '–'}</td>
      <td data-edit="contactEmail" data-row="${i}">${mailLink(c.contactEmail)}</td>
      <td class="nw" data-edit="elora" data-row="${i}">${esc(c.eloraInstituteId || '–')}</td>
      <td class="num">${c.machines}</td>
      <td class="nw">${validUpto(c)}</td><td class="nw">${esc(c.active ? HEALTH[c.health] : 'Inactive')}</td></tr>`))}</div>` +
      pager(r, 'client');
    resizableColumns(list, 'clients');
    if (can.editClients()) inlineEdit(list, r.items, CLIENT_EDITS, refresh);
  };
  const refresh = filterList(box, {
    state,
    path: 'client-dashboard',
    url: '/api/clients',
    address: () => ({ ...state, active: state.active === 'true' ? '' : state.active || 'all', page: state.page > 1 ? state.page : '' }),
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
  drawStrip($('[data-strip]', box));
}

/** The primary contact, or the first; a new client without contacts gets one from its name. */
function setContact(body, key, value) {
  const primary = body.contacts.find((k) => k.isPrimary) || body.contacts[0];
  if (primary) primary[key] = value || null;
  else if (key === 'name' && value) body.contacts.push({ id: null, name: value, designation: null, phone: null, email: null, isPrimary: true });
  else refuse(null, 'Add the contact person first');
}

const one = (name, label, value, type = 'text') => [{ name, label, type, value }];
/** Client fields that can be edited right in the list. Each save reads the latest client and changes only this. */
const CLIENT_EDITS = {
  name: { label: 'Client name', inputs: one('v', 'Client name', (c) => c.name), save: (c, v) => saveClient(c.id, (b) => { b.name = v.v; }) },
  address: {
    label: 'Address',
    inputs: [{ name: 'city', label: 'City', value: (c) => c.city },
      { name: 'state', label: 'State', value: (c) => c.state, options: Object.fromEntries(Object.values(STATES).map((s) => [s, s])) }],
    save: (c, v) => saveClient(c.id, (b) => { b.city = v.city; b.state = v.state; })
  },
  licensee: { label: 'Licensee', inputs: one('v', 'Licensee', (c) => c.rsoName), save: (c, v) => saveClient(c.id, (b) => { b.rsoName = v.v || null; }) },
  contact: {
    label: 'Contact',
    inputs: [{ name: 'name', label: 'Contact person', value: (c) => c.contactName }, { name: 'phone', label: 'Mobile no.', type: 'tel', value: (c) => c.contactPhone }],
    save: (c, v) => saveClient(c.id, (b) => { setContact(b, 'name', v.name); setContact(b, 'phone', v.phone); })
  },
  contactEmail: { label: 'Email', inputs: one('v', 'Email', (c) => c.contactEmail, 'email'), save: (c, v) => saveClient(c.id, (b) => setContact(b, 'email', v.v)) },
  elora: { label: 'Ins. eLORA ID', inputs: one('v', 'Ins. eLORA ID', (c) => c.eloraInstituteId), save: (c, v) => saveClient(c.id, (b) => { b.eloraInstituteId = v.v || null; }) }
};

/** The earliest date a machine's QA runs out: the hospital is covered until then. */
const validUpto = (c) => {
  if (!c.machines) return '–';
  return c.earliestDue ? fmtDate(c.earliestDue) : 'No QA on record';
};

async function drawStrip(strip) {
  let s;
  try { s = await get('/api/crm/summary'); } catch (error) { strip.innerHTML = empty(error.message); return; }
  const stat = (href, n, label, tone = '') => `<a class="stat ${tone}" href="${href}"><b data-count="${n}">${n}</b><span>${label}</span></a>`;
  strip.innerHTML = stat('#client-dashboard', s.activeClients, 'Active clients') +
    stat('#equipment-register', s.unitsInService, 'Machines in service') +
    stat('#equipment-register/due?tab=OVERDUE', s.overdue, 'QA overdue', s.overdue ? 'red' : '') +
    stat('#equipment-register/due?tab=DUE_SOON', s.dueSoon, 'QA due soon', s.dueSoon ? 'amber' : '') +
    stat('#equipment-register/due?tab=NO_QA', s.noQa, 'No QA on record') +
    stat('#service', s.openRequests, s.stuckRequests ? `Open requests · ${s.stuckRequests} stuck` : 'Open requests', s.stuckRequests ? 'amber' : '');
  countUp(strip);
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
      <div class="wide"><button type="button" class="btn sm" data-add-contact>+ Add contact</button></div><div class="err wide" role="alert"></div></fieldset>
    <fieldset data-field="photo"><legend>Hospital photo</legend>
      <div class="photo-pick wide"><div class="photo-frame" data-photo-view></div>
        <div class="photo-tools"><label class="btn sm">Choose photo<input type="file" accept="${PHOTO_TYPES.join(',')}" data-photo hidden></label>
          <button type="button" class="btn ghost sm" data-photo-remove hidden>Remove photo</button>
          <small>JPEG, PNG or WebP. It is shrunk before upload and shows on the Equipment Register card.</small></div></div>
      <div class="err wide" role="alert"></div></fieldset>`, client ? 'Save changes' : 'Save client', back);

  const form = $('form', box);
  const photo = photoPicker(form, client);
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
    save: async (values) => {
      const body = { ...values, contacts: contacts() };
      const saved = await (client ? put(`/api/clients/${client.id}`, body) : post('/api/clients', body));
      // The client is saved by now, so a refused photo must not keep the form open (a second save would add it twice).
      try { await photo.commit(saved.id); } catch (error) { toast(`Client saved, but not the photo: ${error.message}`, 'bad'); }
      return saved;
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

/**
 * The photo field: shows the saved photo, a newly chosen one (shrunk at once, so a bad file is refused while the person
 * is still on the form) or the hospital's initials. commit(id) uploads or removes it after the client is saved.
 */
function photoPicker(form, client) {
  const view = $('[data-photo-view]', form);
  const remove = $('[data-photo-remove]', form);
  const error = $('[data-field=photo] .err', form);
  let chosen = null;
  let removed = false;
  const show = (src) => {
    view.innerHTML = src ? `<img src="${esc(src)}" alt="Hospital photo">` : `<span class="photo-mark">${esc(initials(form.elements.name.value.trim() || 'Hospital'))}</span>`;
    remove.hidden = !src;
  };
  show(client && client.imageVersion ? photoUrl(client.id, client.imageVersion) : '');
  $('[data-photo]', form).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    error.textContent = '';
    try {
      chosen = await shrinkPhoto(file);
      removed = false;
      show(await dataUrl(chosen));
      form.dispatchEvent(new Event('change'));
    } catch (failure) {
      error.textContent = failure.message;
    }
  });
  remove.addEventListener('click', () => {
    chosen = null;
    removed = true;
    show('');
    form.dispatchEvent(new Event('change'));
  });
  form.elements.name.addEventListener('input', () => { if (!$('img', view)) show(''); });
  return {
    commit: async (id) => {
      if (chosen) await put(`/api/clients/${id}/image`, chosen);
      else if (removed && client && client.imageVersion) await del(`/api/clients/${id}/image`);
    }
  };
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
      `<div data-line></div></div>${qrBox(clientScan(c.id), `#client-dashboard/${c.id}/scan`)}</div>` +
    '<div class="tabs" role="tablist"></div><div data-tab-body></div>';

  wireBundles(box, bundles);
  wireTabs(box, c, hospitalTimeline($('[data-line]', box), c));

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

/** The tabs under a client. Timeline draws the same events as the strip above it. */
function wireTabs(box, c, line) {
  const tabs = {
    Equipment: async (body) => {
      const { items } = await get('/api/equipment' + query({ clientId: c.id }));
      body.innerHTML = items.length ? machineTable(items, { client: false }) : empty('No machines yet',
        can.editEquipment() && c.active ? `<a class="btn pri" href="#equipment-register/new?client=${c.id}">Add the first machine</a>` : '');
    },
    Requests: async (body) => {
      const { items } = await get('/api/requests' + query({ clientId: c.id }));
      body.innerHTML = items.length ? table(['Request', 'Date', 'Machines', 'Visit', 'Status'], items.map((r) => `<tr><td><a href="#service/${r.id}"><b>${esc(r.requestNo)}</b></a></td><td>${fmtDate(r.requestDate)}</td><td>${r.machinesDone}/${r.machines}</td><td>${fmtDate(r.visitDate)}</td><td>${statusBadge(r.status)}</td></tr>`)) : empty('No requests yet');
    },
    Timeline: (body) => line.list(body),
    Contacts: async (body) => {
      body.innerHTML = c.contacts.length ? table(['Name', 'Designation', 'Phone', 'Email'], c.contacts.map((k) => `<tr><td><b>${esc(k.name)}</b> ${k.isPrimary ? badge('Primary', 'blue') : ''}</td><td>${esc(k.designation || '–')}</td><td>${esc(k.phone || '–')}</td><td>${esc(k.email || '–')}</td></tr>`)) : empty('No contacts yet');
    },
    Reports: async (body) => { body.innerHTML = comingSoon('QA & Reports'); },
    Invoices: async (body) => { body.innerHTML = comingSoon('Accounts'); },
    Feedback: async (body) => { body.innerHTML = comingSoon('Client Feedback'); }
  };
  const bar = $('.tabs', box);
  const body = $('[data-tab-body]', box);
  bar.innerHTML = Object.keys(tabs).map((t) => `<button role="tab" data-tab="${t}">${t}</button>`).join('');
  const open = (name) => {
    $$('[data-tab]', bar).forEach((b) => { b.classList.toggle('on', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
    // A fresh box per tab, so a slow tab can't draw over the one opened after it.
    const pane = document.createElement('div');
    body.replaceChildren(pane);
    load(pane, () => tabs[name](pane), 4);
  };
  onClick(bar, '[data-tab]', (b) => open(b.dataset.tab));
  open('Equipment');
}
