/* Equipment Register: list, due tracking, Excel import, form and the machine page. */
import {
  $, $$, AERB, EQUIPMENT_STATUS, MODALITIES, SERVICE_TYPES, badge, busy, can, countUp, debounce, dueBadge, empty, esc, facts, field, fmtDate,
  fmtMonth, formValues, get, icon, input, itemBadge, modal, modality, nextDue, options, pageHead, plural, post, printHtml, put, query, refuse, searchBox, select,
  table, textarea, toast, today, undoToast
} from '../core.js';
import { machineScan, qrBox, qrSvg } from '../qr.js';
import { drawHorizon, drawPulse } from './horizon.js';
import { machineScanPage } from './scan.js';
import { studio } from './studio.js';
import { bundleCards, clientPicker, createRequests, go, keepFilters, load, machineTable, startQa, wireBundles, wirePicks } from './shared.js';

export function equipmentPage(box, { params, query: q }) {
  const [id, action] = params;
  if (id === 'due') return duePage(box, q);
  if (id === 'import') return importPage(box);
  if (id === 'new') return load(box, async () => {
    const [client, settings] = await Promise.all([presetClient(q.get('client')), get('/api/crm/settings')]);
    formPage(box, null, client, settings.qaFrequencyMonths);
  });
  if (id && action === 'edit') return load(box, async () => formPage(box, await get(`/api/equipment/${encodeURIComponent(id)}`), null));
  if (id && action === 'scan') return machineScanPage(box, id);
  if (id) return load(box, () => machinePage(box, id));
  return listPage(box, q);
}

async function presetClient(id) {
  if (!id) return null;
  const c = await get(`/api/clients/${encodeURIComponent(id)}`);
  return c.active ? c : null;
}

/* ---------- QR stickers ---------- */

const printStickers = (machines) => printHtml(`<div class="stickers">${machines.map((m) => `<div class="sticker">${qrSvg(machineScan(m.id))}<div><b>${esc(MODALITIES[m.modality])}</b><span>${esc(m.clientName)}</span><span>S/N ${esc(m.serialNo)}</span><span>Next QA: ${m.nextDueDate ? fmtDate(m.nextDueDate) : 'not on record'}</span></div></div>`).join('')}</div>`, 'print-stickers');

/* ---------- List ---------- */

function listPage(box, q) {
  const state = { q: q.get('q') || '', modality: q.get('modality') || '', status: q.get('status') || '' };
  box.innerHTML = pageHead('Equipment Register', `<a class="btn" href="#equipment-register/due">Due tracking</a>
    <button class="btn" data-print disabled>Print QR stickers (0)</button>
    ${can.editEquipment() ? '<a class="btn" href="#equipment-register/import">Import</a><a class="btn pri" href="#equipment-register/new" data-new>+ New machine</a>' : ''}`) +
    `<div class="filters">
      ${searchBox('Search serial, client, make, model or AERB ID  ( / )', state.q)}
      <select data-f="modality" aria-label="Modality">${options(MODALITIES, state.modality, 'All modalities')}</select>
      <select data-f="status" aria-label="Status">${options(EQUIPMENT_STATUS, state.status, 'Any status')}</select>
    </div><div data-list></div>`;
  const list = $('[data-list]', box);
  const print = $('[data-print]', box);
  let rows = [];
  let chosen = [];
  let asked = 0;
  const refresh = () => {
    const mine = ++asked;
    // A late keystroke must not change the address of the page opened after this one.
    if (!box.isConnected) return undefined;
    keepFilters('equipment-register', state);
    chosen = [];
    print.disabled = true;
    print.textContent = 'Print QR stickers (0)';
    return load(list, async () => {
      const r = await get('/api/equipment' + query(state));
      if (mine !== asked) return;
      rows = r.items;
      if (!rows.length) {
        list.innerHTML = empty(state.q || state.modality || state.status ? 'No machine matches these filters' : 'No machines yet');
        return;
      }
      list.innerHTML = machineTable(rows, { pick: () => true }) + pager(r);
      wirePicks(list, (ids) => {
        chosen = ids;
        print.disabled = !ids.length;
        print.textContent = `Print QR stickers (${ids.length})`;
      });
    });
  };
  print.addEventListener('click', () => printStickers(rows.filter((m) => chosen.includes(m.id))));
  $('[data-search]', box).addEventListener('input', debounce((e) => { state.q = e.target.value; refresh(); }));
  $$('[data-f]', box).forEach((s) => s.addEventListener('change', () => { state[s.dataset.f] = s.value; refresh(); }));
  refresh();
}

const pager = (r) => `<div class="pager"><span>${r.total > r.items.length ? `Showing the first ${r.items.length} of ${r.total}. Use the filters to narrow the list.` : plural(r.total, 'machine')}</span></div>`;

/* ---------- Due tracking ---------- */

const TABS = { OVERDUE: 'Overdue', DUE_SOON: 'Due soon', NO_QA: 'No QA' };

function duePage(box, q) {
  const month = q.get('month') || '';
  const state = { bucket: Object.hasOwn(TABS, q.get('tab')) ? q.get('tab') : month ? '' : 'OVERDUE', month, modality: '' };
  box.innerHTML = pageHead('Due tracking', can.editRequests() ? '<button class="btn pri" data-create disabled>Create requests (0)</button>' : '') +
    `<div data-pulse></div><div data-chart></div><div data-bundles></div><div class="tabs" role="tablist"></div>
    <div class="filters"><select data-modality aria-label="Modality">${options(MODALITIES, '', 'All modalities')}</select></div><div data-list></div>`;
  const list = $('[data-list]', box);
  const create = $('[data-create]', box);
  let chosen = [];
  let asked = 0;

  load($('[data-chart]', box), async () => {
    const [d, horizon] = await Promise.all([get('/api/equipment/due-months'), get('/api/equipment/due-horizon')]);
    drawPulse($('[data-pulse]', box), d, horizon.items);
    countUp($('[data-pulse]', box));
    drawHorizon($('[data-chart]', box), d, horizon.items, state);
    const counts = { OVERDUE: d.overdue, DUE_SOON: d.dueSoon, NO_QA: d.noQa };
    const bar = $('.tabs', box);
    bar.innerHTML = Object.entries(TABS).map(([k, l]) => `<a role="tab" class="${state.bucket === k ? 'on' : ''}" aria-selected="${state.bucket === k}" href="#equipment-register/due?tab=${k}">${l} <span class="count">${counts[k]}</span></a>`).join('') +
      (month ? `<a role="tab" class="on" aria-selected="true" href="#equipment-register/due${query({ month })}">${esc(fmtMonth(month))}</a>` : '');
  }, 3);

  // The bundles are an extra; the page works without them.
  get('/api/equipment/bundles?days=30').then(({ items }) => {
    if (!items.length || !box.isConnected) return;
    const b = $('[data-bundles]', box);
    b.innerHTML = `<details class="note blue" ${items.length <= 3 ? 'open' : ''}><summary><b>${icon('spark')}Bundle into one visit</b> · ${plural(items.length, 'client')} with 2 or more machines due within 30 days</summary>${bundleCards(items)}</details>`;
    wireBundles(b, items);
  }).catch((error) => toast(error.message, 'bad'));

  const refresh = () => {
    const mine = ++asked;
    return load(list, async () => {
      const r = await get('/api/equipment/due' + query(state));
      if (mine !== asked) return;
      if (!r.items.length) {
        list.innerHTML = empty('Nothing due here');
        pick([]);
        return;
      }
      list.innerHTML = machineTable(r.items, { pick: can.editRequests() ? (m) => !(m.openServices || '').includes('QA_TEST=') : null }) + pager(r);
      if (can.editRequests()) wirePicks(list, pick);
    });
  };
  const pick = (ids) => {
    chosen = ids;
    if (!create) return;
    create.disabled = !ids.length;
    create.textContent = `Create requests (${ids.length})`;
  };
  if (create) create.addEventListener('click', () => createRequests(create, chosen).then(() => { create.disabled = !chosen.length; }));
  $('[data-modality]', box).addEventListener('change', (e) => { state.modality = e.target.value; refresh(); });
  refresh();
}

/* ---------- Form ---------- */

function formPage(box, machine, client, months) {
  if (!can.editEquipment()) { box.innerHTML = empty('Your role is not allowed to change machines'); return; }
  if (machine && machine.status === 'DECOMMISSIONED') { box.innerHTML = empty('This machine is decommissioned. Put it back in service first.', `<a class="btn" href="#equipment-register/${machine.id}">Back</a>`); return; }
  const m = machine || { aerbStatus: 'NOT_YET_APPLIED', status: 'IN_SERVICE', qaFrequencyMonths: months };
  const back = machine ? `#equipment-register/${machine.id}` : client ? `#client-dashboard/${client.id}` : '#equipment-register';
  const num = (name, label) => field(name, label, input(name, m[name], 'type="number" min="0.01" step="any" inputmode="decimal"'));
  box.innerHTML = pageHead(machine ? `Edit ${esc(m.serialNo)}` : 'New machine') + `<form class="form crm-form" novalidate>
    <fieldset><legend>Machine</legend>
      ${field('clientId', 'Client', '<div data-client></div>', { wide: true, required: true })}
      ${field('modality', 'Modality', select('modality', options(MODALITIES, m.modality, 'Choose…')), { required: true })}
      ${field('serialNo', 'Serial number', input('serialNo', m.serialNo, 'maxlength="60" autocomplete="off" spellcheck="false"'), { required: true })}
      ${field('make', 'Make', input('make', m.make, 'maxlength="80"'))}
      ${field('model', 'Model', input('model', m.model, 'maxlength="80"'))}
      ${field('room', 'Room', input('room', m.room, 'maxlength="80"'))}
      ${field('installationDate', 'Installation date', input('installationDate', m.installationDate, `type="date" max="${today()}"`))}
      ${field('tubeSerial', 'Tube serial', input('tubeSerial', m.tubeSerial, 'maxlength="60"'))}
      ${num('maxKvp', 'Max kVp')}${num('maxMa', 'Max mA')}${num('maxMas', 'Max mAs')}${num('ratedContinuousMa', 'Rated continuous mA')}
      ${field('status', 'Status', select('status', options({ IN_SERVICE: 'In service', UNDER_REPAIR: 'Under repair' }, m.status)))}
    </fieldset>
    <fieldset><legend>AERB</legend>
      ${field('aerbStatus', 'AERB status', select('aerbStatus', options(AERB, m.aerbStatus)))}
      ${field('licenceRegNo', 'Licence / registration no.', input('licenceRegNo', m.licenceRegNo, 'maxlength="60"'), { required: true })}
      ${field('aerbEquipmentId', 'AERB equipment ID', input('aerbEquipmentId', m.aerbEquipmentId, 'maxlength="60"'))}
    </fieldset>
    <fieldset><legend>QA</legend>
      ${field('lastQaDate', 'Last QA date', input('lastQaDate', m.lastQaDate, `type="date" max="${today()}" ${machine ? 'disabled' : ''}`), { hint: machine ? 'Only an authorised QA report changes this' : 'From old records. Leave empty if never tested' })}
      ${field('qaFrequencyMonths', 'QA every (months)', input('qaFrequencyMonths', m.qaFrequencyMonths, 'type="number" min="1" max="60" step="1"'))}
      <div class="f"><label>Next due</label><div class="computed" data-next aria-live="polite"></div></div>
    </fieldset>
    <div class="form-actions"><button class="btn pri">${machine ? 'Save changes' : 'Save machine'}</button><a class="btn" href="${back}">Cancel</a></div></form>`;

  const form = $('form', box);
  const el = form.elements;
  let clientId = machine ? machine.clientId : client ? client.id : null;
  clientPicker($('[data-client]', form), {
    preset: machine ? { id: machine.clientId, name: machine.clientName, city: machine.clientCity } : client,
    locked: !!machine,
    onPick: (c) => { clientId = c ? c.id : null; shown = c; refresh(); }
  });

  const due = () => {
    const date = nextDue(el.lastQaDate.value, Number(el.qaFrequencyMonths.value));
    const next = $('[data-next]', form);
    next.textContent = date ? fmtDate(date) : 'No QA on record';
    next.classList.toggle('none', !date);
  };
  const licence = () => { $('[data-field="licenceRegNo"]', form).hidden = !['REGISTRATION', 'LICENCE'].includes(el.aerbStatus.value); };
  const tube = () => {
    const changed = machine && el.tubeSerial.value.trim() !== (machine.tubeSerial || '');
    $('[data-field="tubeSerial"] .hint', form).textContent = changed ? `Saved as a tube change${machine.tubeSerial ? ` from ${machine.tubeSerial}` : ''}` : '';
  };
  form.addEventListener('input', () => { due(); licence(); tube(); });
  form.addEventListener('change', () => { due(); licence(); });
  due();
  licence();

  let shown = machine ? { name: machine.clientName, city: machine.clientCity } : client;
  const refresh = studio(box, {
    eyebrow: 'Equipment Register',
    title: machine ? `Edit ${machine.serialNo}` : 'New machine',
    back,
    preview: () => {
      const last = el.lastQaDate.value;
      const next = nextDue(last, Number(el.qaFrequencyMonths.value));
      const line = (label, value) => `<div><dt>${label}</dt><dd>${value ? esc(value) : '<span class="blank"></span>'}</dd></div>`;
      return `<div class="pv-head">${el.modality.value ? modality(el.modality.value) : '<span class="pv-sub">Choose a modality</span>'}</div>
        <b class="pv-name">${esc(el.serialNo.value.trim() || 'Serial number')}</b><span class="pv-sub">${esc([el.make.value.trim(), el.model.value.trim()].filter(Boolean).join(' ') || 'Make and model')}</span>
        <div class="pv-track"><div><small>Last QA</small><b>${last ? fmtDate(last) : 'Never'}</b></div><i></i><div><small>Next due</small><b class="${next && next < today() ? 'late' : ''}">${next ? fmtDate(next) : '–'}</b></div></div>
        <dl>${line('Client', shown && shown.name)}${line('Room', el.room.value.trim())}${line('AERB', AERB[el.aerbStatus.value])}${line('Licence / registration', $('[data-field="licenceRegNo"]', form).hidden ? '–' : el.licenceRegNo.value.trim())}${line('Tube', el.tubeSerial.value.trim())}</dl>
        ${machine ? `<div class="pv-qr">${qrSvg(machineScan(machine.id))}<small>Its QR shows these details as soon as you save</small></div>` : '<small class="pv-sub">Its QR code is ready as soon as you save</small>'}`;
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy($('.form-actions .btn.pri', form), async () => {
      if (!/^\d*$/.test(el.qaFrequencyMonths.value.trim())) refuse('qaFrequencyMonths', 'QA frequency must be a whole number of months');
      const body = { ...formValues(form), clientId };
      if ($('[data-field="licenceRegNo"]', form).hidden) body.licenceRegNo = null;
      if (machine) body.siteId = machine.siteId;
      const saved = machine ? await put(`/api/equipment/${machine.id}`, body) : await post('/api/equipment', body);
      toast(machine ? 'Changes saved' : 'Machine added');
      go(`equipment-register/${saved.id}`);
    }, form);
  });
}

/* ---------- Machine page ---------- */

async function machinePage(box, id) {
  const m = await get(`/api/equipment/${encodeURIComponent(id)}`);
  const history = await get(`/api/equipment/${m.id}/history`);
  const out = m.status === 'DECOMMISSIONED';
  const requestable = !out && m.clientActive && !m.openRequestId && can.editRequests();
  box.innerHTML = pageHead(`${esc(MODALITIES[m.modality])} · ${esc(m.serialNo)} ${dueBadge(m)}`, [
    startQa(m),
    requestable ? `<a class="btn" href="#service/new?client=${m.clientId}&equipment=${m.id}">+ New request</a>` : '',
    can.editEquipment() && !out ? `<a class="btn" href="#equipment-register/${m.id}/edit">Edit</a>` : '',
    can.editEquipment() ? (out ? '<button class="btn pri" data-in>Put back in service</button>' : '<button class="btn" data-out>Decommission</button>') : ''
  ].join(''), `<a href="#client-dashboard/${m.clientId}">${esc(m.clientName)}</a> · ${esc(m.clientCity)}${m.openRequestId ? ` · in request <a href="#service/${m.openRequestId}">${esc(m.openRequest)}</a>` : ''}`) +
    (out ? `<div class="note">Decommissioned on ${fmtDate(m.decommissionedOn)}: ${esc(m.decommissionReason)}</div>` : '') +
    `<div class="split"><div>${facts([['Make / model', [m.make, m.model].filter(Boolean).join(' ')], ['Serial no.', m.serialNo], ['Tube serial', m.tubeSerial], ['Room', m.room], ['Site', m.siteName],
      ['Max kVp', m.maxKvp], ['Max mA', m.maxMa], ['Max mAs', m.maxMas], ['Rated continuous mA', m.ratedContinuousMa], ['Installed', fmtDate(m.installationDate)],
      ['AERB status', AERB[m.aerbStatus]], ['Licence / registration no.', m.licenceRegNo], ['AERB equipment ID', m.aerbEquipmentId], ['Client eLORA ID', m.eloraInstituteId],
      ['Last QA', fmtDate(m.lastQaDate)], ['QA every', plural(m.qaFrequencyMonths, 'month')], ['Next due', m.nextDueDate ? fmtDate(m.nextDueDate) : 'No QA on record'], ['Status', EQUIPMENT_STATUS[m.status]]])}</div>
    ${qrBox(machineScan(m.id), `#equipment-register/${m.id}/scan`, `<button class="btn" data-sticker>${icon('print')}Print sticker</button>`)}</div>
    <h3>QA history</h3>${history.tests.length ? `<ol class="timeline">${history.tests.map((t) => `<li><time>${fmtDate(t.reportDate || t.requestDate)}</time><span><a href="#service/${t.requestId}">${esc(t.requestNo)}</a> · ${esc(SERVICE_TYPES[t.serviceType])} ${itemBadge(t.itemStatus)}${t.ulrNo ? ` · ULR ${esc(t.ulrNo)}` : ''}${t.notTestedReason ? ` · ${esc(t.notTestedReason)}` : ''}${t.engineer ? ` · ${esc(t.engineer)}` : ''}</span></li>`).join('')}</ol>` : noTests()}
    <h3>Tube changes</h3>${history.tubes.length ? `<ol class="timeline">${history.tubes.map((t) => `<li><time>${fmtDate(t.changedOn)}</time><span>${esc(t.oldTubeSerial || 'none')} → <b>${esc(t.newTubeSerial || 'none')}</b>${t.changedBy ? ` · ${esc(t.changedBy)}` : ''}</span></li>`).join('')}</ol>` : empty('No tube changes recorded')}`;

  $('[data-sticker]', box).addEventListener('click', () => printStickers([m]));
  const reload = () => { if (box.isConnected) load(box, () => machinePage(box, id)); };
  const off = $('[data-out]', box);
  if (off) off.addEventListener('click', () => modal({
    title: `Decommission ${m.serialNo}`, submit: 'Decommission', danger: true,
    body: (m.openRequestId ? `<div class="note amber">${icon('alert')}Still in ${esc(m.openRequest)}. Mark it "Not tested" there too.</div>` : '') + field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="300"'), { required: true }) + field('date', 'Date', input('date', today(), `type="date" max="${today()}"`), { required: true }),
    onSubmit: ({ reason, date }) => {
      if (!reason || reason.length < 5) refuse('reason', 'Write a reason of at least 5 characters');
      if (!date) refuse('date', 'Date is required');
      if (date > today()) refuse('date', "Date can't be in the future");
      undoToast(`${m.serialNo} decommissioned`, async (how) => {
        await post(`/api/equipment/${m.id}/decommission`, { reason, date }, how);
        reload();
      });
    }
  }));
  const on = $('[data-in]', box);
  if (on) on.addEventListener('click', () => busy(on, async () => {
    await post(`/api/equipment/${m.id}/recommission`);
    toast(`${m.serialNo} is back in service`);
    reload();
  }));
}

const noTests = () => empty('No QA report or visit recorded in the app yet');

/* ---------- Import ---------- */

const SAMPLE = `Client\tModality\tSerial No\tMake\tModel\tAERB status\tLicence No\tRoom\tLast QA date
CL-0001\tC-Arm\tSAMPLE-001\tSiemens\tCios\tNot yet applied\t\tOT 1\t22/11/2025
CL-0001\tDental X-ray\tSAMPLE-002\tSatelec\tX-Mind\tRegistration\tTN/REG/0001\tChair 2\t22 Nov 2025
CL-0001\tUltrasound\tSAMPLE-003\tGE\tLogiq\t\t\tRoom 3\t`;

/** Reads pasted cells or CSV: tab or comma, quoted cells, quotes doubled inside quotes. */
export function parseCells(text) {
  const clean = text.replace(/^﻿/, '');
  const separator = clean.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === separator) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  row.push(cell);
  rows.push(row);
  const filled = rows.filter((r) => r.some((c) => c.trim() !== ''));
  const heads = (filled.shift() || []).map((h) => h.trim());
  return filled.map((r) => Object.fromEntries(heads.map((h, i) => [h, (r[i] || '').trim()]).filter(([h]) => h)));
}

function importPage(box) {
  if (!can.editEquipment()) { box.innerHTML = empty('Your role is not allowed to import machines'); return; }
  box.innerHTML = pageHead('Import machines', '<a class="btn" href="#equipment-register">Back</a>') +
    `<ol class="steps"><li class="on">1 Paste or upload</li><li>2 Check</li><li>3 Import</li></ol>
    <p class="sub">Copy the cells from Excel with the heading row and paste them here, or choose a CSV file. Columns: Client (code or exact name), Modality, Serial no., Make, Model, AERB status, Licence no., Tube, kVp, mA, Room, Installation date, Last QA date, Frequency, Status.</p>
    <textarea class="paste" data-text rows="8" aria-label="Cells to import" spellcheck="false"></textarea>
    <div class="actions"><label class="btn">Choose CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv" hidden data-file></label><button class="btn" data-sample>Use sample rows</button><button class="btn pri" data-check>Check</button></div><div data-result></div>`;
  const text = $('[data-text]', box);
  const result = $('[data-result]', box);
  const step = (n) => $$('.steps li', box).forEach((li, i) => li.classList.toggle('on', i < n));
  const clear = () => { result.innerHTML = ''; step(1); };
  text.addEventListener('input', clear);
  $('[data-sample]', box).addEventListener('click', () => { text.value = SAMPLE; clear(); });
  $('[data-file]', box).addEventListener('change', async (e) => {
    const [file] = e.target.files;
    if (file) { text.value = await file.text(); clear(); }
    e.target.value = '';
  });

  $('[data-check]', box).addEventListener('click', (e) => busy(e.target, async () => {
    const rows = parseCells(text.value);
    if (!rows.length) refuse(null, 'Paste a heading row and at least one machine');
    const checked = await post('/api/equipment/import', { rows, dryRun: true });
    step(2);
    draw(checked, rows);
  }));

  function draw(checked, rows) {
    result.innerHTML = `<p><b>${plural(checked.valid, 'row')} ready</b>${checked.invalid ? ` · ${checked.invalid} with a problem, which will be left out` : ''}</p>` +
      table(['Row', 'Result', 'Modality', 'Serial no.'], checked.rows.map((r) => `<tr><td>${r.row}</td><td>${r.ok ? badge('Ready', 'green', 'check') : badge(r.error, 'red long', 'close')}</td><td>${r.modality ? modality(r.modality) : '–'}</td><td>${esc(r.serialNo || '–')}</td></tr>`)) +
      `<div class="actions"><button class="btn pri" data-import ${checked.valid ? '' : 'disabled'}>Import ${plural(checked.valid, 'ready row')}</button></div>`;
    $('[data-import]', result).addEventListener('click', (e) => busy(e.target, async () => {
      const ready = rows.filter((_, i) => checked.rows[i].ok);
      const saved = await post('/api/equipment/import', { rows: ready, dryRun: false });
      step(3);
      const failed = saved.rows.filter((r) => !r.ok);
      result.innerHTML = `<div class="note ${failed.length ? 'amber' : 'green'}"><b>${plural(saved.imported, 'machine')} imported.</b> ${failed.map((r) => `${esc(r.serialNo)}: ${esc(r.error)}`).join(' · ')} <a href="#equipment-register">Open the register</a></div>`;
      toast(`${plural(saved.imported, 'machine')} imported`);
    }));
  }
}
