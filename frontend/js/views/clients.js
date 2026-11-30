/* Client Dashboard: list, form and the client page ("Client 360"). */
import {
  $, $$, CLIENT_TYPES, HEALTH, MODALITIES, NABH, STATES, ago, badge, busy, can, comingSoon, countUp, daysBetween, debounce, dueBadge, empty, esc,
  facts, field, fmtDate, fmtTimeDate, formValues, get, healthDot, icon, input, modal, options, pageHead, plural, post, put, query, refuse, searchBox, select,
  statusBadge, table, textarea, toast, today, undoToast
} from '../core.js';
import { remember } from '../hover.js';
import { clientScan, qrBox, qrSvg } from '../qr.js';
import { clientScanPage } from './scan.js';
import { ring, studio } from './studio.js';
import { bundleCards, go, keepFilters, load, machineTable, wireBundles } from './shared.js';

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
  box.innerHTML = pageHead('Client Dashboard',
    `<a class="btn" data-export download>Export</a>${can.editClients() ? '<a class="btn pri" href="#client-dashboard/new" data-new>+ New client</a>' : ''}`) +
    `<div class="strip" data-strip>${'<div class="stat"></div>'.repeat(6)}</div>
    <div class="filters">
      ${searchBox('Search name, city, GSTIN or eLORA ID  ( / )', state.q)}
      <select data-f="type" aria-label="Type">${options(CLIENT_TYPES, state.type, 'All types')}</select>
      <select data-f="health" aria-label="QA health">${options(HEALTH, state.health, 'Any QA health')}</select>
      <select data-f="active" aria-label="Active">${options({ true: 'Active', false: 'Inactive' }, state.active, 'Active and inactive')}</select>
    </div><div data-list></div>`;

  const list = $('[data-list]', box);
  let asked = 0;
  const refresh = () => {
    const mine = ++asked;
    // A late keystroke must not change the address of the page opened after this one.
    if (!box.isConnected) return undefined;
    keepFilters('client-dashboard', { q: state.q, type: state.type, health: state.health, active: state.active === 'true' ? '' : state.active || 'all', page: state.page > 1 ? state.page : '' });
    $('[data-export]', box).href = '/api/clients/export.csv' + query({ ...state, page: undefined });
    return load(list, async () => {
      const r = await get('/api/clients' + query(state));
      if (mine === asked) drawList(r);
    });
  };
  const drawList = (r) => {
    if (!r.items.length) {
      const filtered = state.q || state.type || state.health;
      list.innerHTML = empty(filtered ? 'No client matches these filters' : 'No clients yet',
        !filtered && can.editClients() ? '<a class="btn pri" href="#client-dashboard/new">Add the first client</a>' : '');
      return;
    }
    const pages = Math.ceil(r.total / r.pageSize);
    list.innerHTML = table(['Client', 'Type', 'City', 'Machines', 'Earliest due', 'GSTIN', 'NABH'], r.items.map((c) => `<tr data-client-id="${c.id}">
      <td><a href="#client-dashboard/${c.id}">${healthDot(c.health)}<b>${esc(c.name)}</b></a><small>${esc(c.clientCode)}${c.active ? '' : ' · inactive'}</small></td>
      <td>${esc(CLIENT_TYPES[c.type])}</td><td>${esc(c.city)}</td><td class="num">${c.machines}</td>
      <td>${earliest(c)}</td><td>${esc(c.gstin || '–')}</td><td>${c.nabhStatus === 'ACCREDITED' ? badge('NABH', 'green') : esc(c.nabhStatus === 'APPLIED' ? 'Applied' : '–')}</td></tr>`)) +
      `<div class="pager"><span>${plural(r.total, 'client')}</span>${pages > 1 ? `<button class="btn sm" data-page="-1" ${r.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${r.page} of ${pages}</span><button class="btn sm" data-page="1" ${r.page >= pages ? 'disabled' : ''}>Next</button>` : ''}</div>`;
    $$('[data-page]', list).forEach((b) => b.addEventListener('click', () => { state.page += Number(b.dataset.page); refresh(); }));
  };
  $('[data-search]', box).addEventListener('input', debounce((e) => { state.q = e.target.value; state.page = 1; refresh(); }));
  $$('[data-f]', box).forEach((s) => s.addEventListener('change', () => { state[s.dataset.f] = s.value; state.page = 1; refresh(); }));
  refresh();
  drawStrip($('[data-strip]', box));
}

const earliest = (c) => {
  if (!c.machines) return '–';
  if (!c.earliestDue) return badge('No QA on record');
  return badge(fmtDate(c.earliestDue), { OVERDUE: 'red', DUE_SOON: 'amber', VALID: 'green' }[c.earliestStatus]);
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
  if (!can.editClients()) { box.innerHTML = empty('Your role is not allowed to change clients'); return; }
  const c = client || { type: 'HOSPITAL', state: 'Tamil Nadu', nabhStatus: 'NOT_ACCREDITED', contacts: [] };
  const back = client ? `#client-dashboard/${client.id}` : '#client-dashboard';
  const stateOptions = Object.values(STATES).sort().map((s) => `<option${s === c.state ? ' selected' : ''}>${esc(s)}</option>`).join('');
  box.innerHTML = pageHead(client ? `Edit ${esc(client.name)}` : 'New client') + `<form class="form crm-form" novalidate>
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
    <div class="form-actions"><button class="btn pri">${client ? 'Save changes' : 'Save client'}</button><a class="btn" href="${back}">Cancel</a></div></form>`;

  const form = $('form', box);
  const contactsBox = $('[data-contacts]', form);
  const addContact = (k = {}) => {
    const row = document.createElement('div');
    row.className = 'contact-row';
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
    isPrimary: $('[name=primary]', row).checked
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
    similar.innerHTML = found.length ? 'Did you mean ' + found.map((s) => `<a href="#client-dashboard/${s.id}">${esc(s.name)} (${esc(s.city)})</a>`).join(', ') + '?' : '';
  }, 300));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.form-actions .btn.pri', form), async () => {
      const body = { ...formValues(form), contacts: contacts() };
      const saved = client ? await put(`/api/clients/${client.id}`, body) : await post('/api/clients', body);
      toast(client ? 'Changes saved' : `Client ${saved.clientCode} added`);
      go(`client-dashboard/${saved.id}`);
    }, form);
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
      const line = (label, value) => `<div><dt>${label}</dt><dd>${value ? esc(value) : '<span class="blank"></span>'}</dd></div>`;
      return `<div class="pv-head"><span class="pv-mark">${esc(initials(name))}</span>${ring(p.percent, `Profile ${p.percent}% complete`)}</div>
        <b class="pv-name">${esc(name || 'Client name')}</b><span class="pv-sub">${esc(CLIENT_TYPES[v.type.value])}${v.city.value.trim() ? ' · ' + esc(v.city.value.trim()) : ''}</span>
        <dl>${line('State', v.state.value)}${line('Phone', v.phone.value.trim())}${line('GSTIN', v.gstin.value.trim().toUpperCase())}${line('eLORA ID', v.eloraInstituteId.value.trim())}${line('Primary contact', primary && primary.name)}${line('NABH', NABH[v.nabhStatus.value])}</dl>`;
    }
  });
  form.elements.name.focus();
}

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/* ---------- Hover card ---------- */

const details = remember(async (id) => {
  const [c, machines] = await Promise.all([get(`/api/clients/${id}`), get('/api/equipment' + query({ clientId: id }))]);
  return { c, machines: machines.items.filter((m) => ['OVERDUE', 'DUE_SOON', 'NO_QA'].includes(m.dueStatus)) };
});

/** What matters about a client, without opening it. */
export async function clientHover(trigger) {
  const { c, machines } = await details(trigger.dataset.clientId);
  const k = c.cards;
  const primary = c.contacts.find((p) => p.isPrimary);
  const fact = (label, value) => value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : '';
  return `<div class="hv-client"><span class="pv-mark">${esc(initials(c.name))}</span><div><b>${esc(c.name)}</b><span>${esc(c.clientCode)} · ${esc(CLIENT_TYPES[c.type])} · ${esc(c.city)}</span></div><a class="hv-qr" href="#client-dashboard/${c.id}/scan" aria-label="Scan view">${qrSvg(clientScan(c.id))}</a></div>
    <div class="hv-stats"><div><b>${k.equipment}</b><span>Machines</span></div><div class="${k.overdue ? 'red' : ''}"><b>${k.overdue}</b><span>Overdue</span></div><div class="${k.dueSoon ? 'amber' : ''}"><b>${k.dueSoon}</b><span>Due soon</span></div><div><b>${k.openRequests}</b><span>Requests</span></div></div>
    ${machines.length ? `<ul class="hv-due">${machines.slice(0, 3).map((m) => `<li><span>${esc(MODALITIES[m.modality])} <em>${esc(m.serialNo)}</em></span>${dueBadge(m)}</li>`).join('')}</ul>${machines.length > 3 ? `<p class="hv-foot">and ${machines.length - 3} more to look at</p>` : ''}` : ''}
    <dl class="hv-facts">${fact('Contact', primary && [primary.name, primary.phone].filter(Boolean).join(' · '))}${fact('Phone', c.phone)}${fact('GSTIN', c.gstin)}${fact('eLORA ID', c.eloraInstituteId)}${fact('NABH', c.nabhStatus === 'ACCREDITED' ? `until ${fmtDate(c.nabhValidUntil)}` : '')}${fact('Next NABH visit', c.nabhNextAssessment && fmtDate(c.nabhNextAssessment))}</dl>`;
}

/* ---------- Client 360 ---------- */

async function clientPage(box, id) {
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  const bundles = c.active ? (await get('/api/equipment/bundles' + query({ clientId: c.id, days: 30 }))).items : [];
  const p = profile(c, c.contacts.some((k) => k.isPrimary));
  const primary = c.contacts.find((k) => k.isPrimary);
  const k = c.cards;
  const health = !k.equipment ? 'NONE' : k.overdue ? 'RED' : k.dueSoon || k.noQa ? 'AMBER' : 'GREEN';
  const healthTone = { RED: 'red', AMBER: 'amber', GREEN: 'green', NONE: 'grey' }[health];
  const actions = [
    can.editRequests() && c.active ? `<a class="btn" href="#service/new?client=${c.id}">+ New request</a>` : '',
    can.editEquipment() && c.active ? `<a class="btn" href="#equipment-register/new?client=${c.id}">+ Add machine</a>` : '',
    can.editClients() ? `<a class="btn" href="#client-dashboard/${c.id}/edit">Edit</a>` : '',
    can.editClients() ? (c.active ? '<button class="btn" data-off>Mark inactive</button>' : '<button class="btn pri" data-on>Reactivate</button>') : ''
  ].join('');
  const edited = c.lastEdited ? ` · Last edited by ${esc(c.lastEdited.by || 'a former user')} · ${esc(ago(c.lastEdited.at))}` : '';

  box.innerHTML = pageHead(`${esc(c.name)} ${badge(HEALTH[health], healthTone)}${c.active ? '' : ' ' + badge('Inactive')}`, actions,
    `${esc(c.clientCode)} · ${esc(CLIENT_TYPES[c.type])} · ${esc(c.city)}, ${esc(c.state)}${edited}`) +
    (c.active ? '' : `<div class="note">Inactive: ${esc(c.inactiveReason)}</div>`) + nabhNote(c) +
    (bundles.length ? `<div class="note blue"><b>${icon('spark')}One visit can cover ${plural(bundles[0].machines.length, 'machine')}</b>${bundleCards(bundles)}</div>` : '') +
    `<div class="strip cards">
      <div class="stat ${k.overdue ? 'red' : k.dueSoon ? 'amber' : ''}"><b data-count="${k.equipment}">${k.equipment}</b><span>Equipment${k.overdue ? ` · ${k.overdue} overdue` : ''}${k.dueSoon ? ` · ${k.dueSoon} due soon` : ''}</span></div>
      <div class="stat"><b data-count="${k.openRequests}">${k.openRequests}</b><span>Open requests</span></div>
      <div class="stat" title="${esc(p.missing.length ? 'Missing: ' + p.missing.join(', ') : 'Nothing missing')}"><b data-count="${p.percent}">${p.percent}<i class="unit">%</i></b><span>Profile complete</span></div>
      <div class="stat soon"><b>–</b><span>Reports issued · coming soon</span></div>
      ${'outstanding' in c ? `<div class="stat ${c.outstanding === null ? 'soon' : ''}"><b>${c.outstanding === null ? '–' : '₹' + esc(Number(c.outstanding).toLocaleString('en-IN'))}</b><span>Outstanding${c.outstanding === null ? ' · coming soon' : ''}</span></div>` : ''}
    </div>` +
    '<div class="split"><div>' + facts([['Primary contact', primary && [primary.name, primary.designation, primary.phone].filter(Boolean).join(' · ')], ['Phone', c.phone], ['Email', c.email],
      ['GSTIN', c.gstin], ['eLORA ID', c.eloraInstituteId], ['RSO', [c.rsoName, c.rsoApprovalNo].filter(Boolean).join(' · ')],
      ['NABH', c.nabhStatus === 'ACCREDITED' ? `Accredited · ${c.nabhNo} · until ${fmtDate(c.nabhValidUntil)}` : NABH[c.nabhStatus]],
      ['Address', [c.address, c.city, c.district !== c.city && c.district, c.state, c.pin].filter(Boolean).join(', ')]]) + `</div>${qrBox(clientScan(c.id), `#client-dashboard/${c.id}/scan`)}</div>` +
    '<div class="tabs" role="tablist"></div><div data-tab-body></div>';

  wireBundles(box, bundles);
  wireTabs(box, c);

  const reload = () => { if (box.isConnected) load(box, () => clientPage(box, id)); };
  const off = $('[data-off]', box);
  if (off) off.addEventListener('click', () => modal({
    title: `Mark ${c.name} inactive`, submit: 'Mark inactive', danger: true,
    body: '<p class="sub">It leaves the due lists and can\'t get new machines or requests. Its history stays.</p>' + (k.openRequests ? `<div class="note amber">${icon('alert')}${plural(k.openRequests, 'request')} ${k.openRequests === 1 ? 'is' : 'are'} still open. Cancel or finish ${k.openRequests === 1 ? 'it' : 'them'} too.</div>` : '') + field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="300"'), { required: true }),
    onSubmit: ({ reason }) => {
      if (!reason || reason.length < 5) refuse('reason', 'Write a reason of at least 5 characters');
      undoToast(`${c.name} marked inactive`, async (how) => {
        await post(`/api/clients/${c.id}/deactivate`, { reason }, how);
        reload();
      });
    }
  }));
  const on = $('[data-on]', box);
  if (on) on.addEventListener('click', () => busy(on, async () => {
    await post(`/api/clients/${c.id}/reactivate`);
    toast(`${c.name} is active again`);
    reload();
  }));
}

function nabhNote(c) {
  if (!c.nabhNextAssessment) return '';
  const days = daysBetween(today(), c.nabhNextAssessment);
  if (days < 0) return '';
  const due = c.nabhMachinesDue;
  return `<div class="note ${due ? 'amber' : 'green'}">${icon('shield')}NABH assessment ${days === 0 ? 'today' : 'in ' + plural(days, 'day')} (${fmtDate(c.nabhNextAssessment)}) · ${due ? `${plural(due, 'machine')} ${due === 1 ? 'needs' : 'need'} QA before that` : 'all machines stay valid until then'}</div>`;
}

const TIMELINE = {
  CLIENT_ADDED: (e) => `Client added as <b>${esc(e.title)}</b>`,
  MACHINE_ADDED: (e) => `Machine added: <a href="#equipment-register/${e.equipmentId}">${esc(MODALITIES[e.detail])} ${esc(e.title)}</a>`,
  REQUEST_RAISED: (e) => `Request <a href="#service/${e.requestId}">${esc(e.title)}</a> raised${e.detail === 'URGENT' ? ' · urgent' : ''}`,
  REQUEST_COMPLETED: (e) => `Request <a href="#service/${e.requestId}">${esc(e.title)}</a> completed`,
  REPORT_ISSUED: (e) => `Report ${esc(e.title)} issued for <a href="#equipment-register/${e.equipmentId}">${esc(MODALITIES[e.detail])}</a>`
};

function wireTabs(box, c) {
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
    Timeline: async (body) => {
      const { items } = await get(`/api/clients/${c.id}/timeline`);
      body.innerHTML = `<ol class="timeline">${items.map((e) => `<li><time>${fmtTimeDate(e.at)}</time><span>${TIMELINE[e.type](e)}</span></li>`).join('')}</ol>`;
    },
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
  $$('[data-tab]', bar).forEach((b) => b.addEventListener('click', () => open(b.dataset.tab)));
  open('Equipment');
}
