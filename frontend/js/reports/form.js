// QA test entry: details, instruments and readings for each test, with live results and autosave.
import { api, errorText } from './api.js';
import { indianDay } from '../dmy.js';
import { $, $$, esc, fmtDate, resultBadge, statusBadge, badge, toast, confirmDialog, promptDialog, debounce } from './ui.js';
import { modality } from './modalities.js';
import { BODIES, cells } from './tests.js';
import { threeDecimals } from './decimals.js';
import { NODE, paintPipeline, wirePipeline } from './pipeline.js';
import { renderReportDocument } from './document.js';

// Test details card, field for field as in the reference: [key, label, type, css class, placeholder, required].
const DETAIL_FIELDS = [
  ['requestNo', 'Service request', 'text', '', 'Not linked'],
  ['customerName', 'Client', 'text', '', 'Client name', true],
  ['equipment', null, 'equipment', 'full', '', true],
  ['testDate', 'QA test date', 'date', '', '', true],
  ['engineerName', 'Tested by', 'text', '', 'Engineer name'],
  ['temperature', 'Temperature (°C)', 'text', '', 'e.g. 24'],
  ['humidity', 'Humidity (%)', 'text', '', 'e.g. 65'],
  ['placeOfSupply', 'Place of supply', 'text', '', 'City'],
  ['workingCondition', 'Working condition of machine', ['Good', 'Satisfactory', 'Needs service']],
  ['remarks', 'Remarks (printed on report)', 'textarea', 'full']
];
const LIMITS = { remarks: 2000, requestNo: 64, customerName: 200, serialNo: 80, temperature: 20, humidity: 20 };
const NA_OPTIONS = ['Not applicable', 'Not feasible in this machine'];

const setPath = (obj, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((a, k) => a[k], obj)[last] = value;
};

export async function renderReportForm(view, me, id) {
  view.innerHTML = '<div class="muted">Loading…</div>';
  const r = await api('/api/reports/' + id);
  if (!r.ok) { view.innerHTML = `<div class="banner">${esc(errorText(r, 'Report not found'))}</div>`; return; }
  const report = r.data;
  // Nothing left to fill in: the printed report takes this page's place, so Back leaves it, and it is not read twice.
  if (!report.actions.edit && !report.actions.review && ['ISSUED', 'SUPERSEDED'].includes(report.status)) {
    history.replaceState(history.state, '', `#report/${id}/print`);
    return renderReportDocument(view, me, id, report);
  }
  const mod = await modality(report.modality);
  const editable = report.actions.edit;
  // The registers behind the drop-downs. Without them (offline, no rights) every field is still typed by hand.
  const picked = editable ? await api('/api/reports/choices?modality=' + encodeURIComponent(report.modality)) : null;
  const state = { details: report.details, readings: report.readings, rowVersion: report.rowVersion, evaluation: report.evaluation, conflict: false,
    choices: picked && picked.ok ? picked.data : null };

  const draw = () => {
    view.innerHTML = page(report, mod, state, editable);
    wire();
    showEvaluation(view, state.evaluation);
    paintPipeline(view, state, detailsDone);
  };

  const recalc = debounce(async () => {
    const res = await api('/api/reports/calculate', { method: 'POST', body: { modality: report.modality, readings: state.readings } });
    if (res.ok) { state.evaluation = res.data; showEvaluation(view, res.data); paintPipeline(view, state, detailsDone); }
  }, 300);

  const save = debounce(async () => {
    if (state.conflict) return false;
    setSaveState('Saving…');
    const res = await api('/api/reports/' + id, { method: 'PUT', body: { rowVersion: state.rowVersion, details: cleanDetails(state.details), readings: state.readings } });
    if (res.ok) { state.rowVersion = res.data.rowVersion; setSaveState('All changes saved'); return true; }
    if (res.status === 409) state.conflict = true;
    setSaveState('Not saved');
    toast(errorText(res, 'Could not save'), false);
    return false;
  }, 800);
  const setSaveState = (t) => { const el = $('#saveState', view); if (el) el.textContent = t; };

  function wire() {
    const root = $('.qa-wrap', view);
    if (editable) {
      // A value chosen from a drop-down (or typed to match one exactly and left) fills the fields that go with it.
      const fillFrom = (el) => {
        const changed = el.dataset.detail ? fillDetails(state.details, el.dataset.detail, state.choices) : false;
        if (changed) { save(); draw(); }
      };
      root.addEventListener('input', (e) => {
        const el = e.target;
        if (el.dataset.path && el.inputMode === 'decimal') {
          const kept = threeDecimals(el.value, e.inputType === 'insertFromPaste');
          if (kept !== el.value) { const at = el.selectionStart; el.value = kept; el.setSelectionRange(at, at); }
        }
        if (el.dataset.path) { const [key, path] = el.dataset.path.split('|'); setPath(state.readings[key], path, el.value); recalc(); save(); }
        else if (el.dataset.detail) { state.details[el.dataset.detail] = el.value; save(); paintPipeline(view, state, detailsDone); }
        else if (el.dataset.inst) { const [i, k] = el.dataset.inst.split('|'); state.details.instruments[+i][k] = el.value; save(); paintPipeline(view, state, detailsDone); }
        // Picked from the list (not typed letter by letter): fill in at once.
        if (el.dataset.list && (!e.inputType || e.inputType === 'insertReplacementText')) fillFrom(el);
      });
      root.addEventListener('change', (e) => {
        const el = e.target;
        if (el.dataset.list) fillFrom(el);
        if (el.dataset.instPick !== undefined) {
          if (pickInstrument(state.details.instruments, el.dataset.instPick, Number(el.value) || null, state.choices)) { save(); draw(); }
          return;
        }
        if (el.dataset.na !== undefined) { state.readings[el.dataset.na].na = el.value || null; save(); recalc.flush(); draw(); }
        else if (el.dataset.path && /\.c$/.test(el.dataset.path)) draw();
        else if (el.dataset.detail === 'testDate') draw();
      });
      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-add-location]')) { state.readings.survey.rows.push({ n: '', c: 'public', v: '' }); save(); draw(); }
        if (e.target.closest('[data-add-inst]')) { state.details.instruments.push({ instrumentId: null, name: '', serialNo: '', make: '', calibratedOn: '', validUntil: '' }); save(); draw(); }
        const rm = e.target.closest('[data-remove-inst]');
        if (rm) { state.details.instruments.splice(+rm.dataset.removeInst, 1); save(); draw(); }
      });
    }
    $$('[data-jump]', view).forEach((a) => { a.onclick = () => document.getElementById(a.dataset.jump).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    wirePipeline(view);

    const on = (sel, fn) => { const b = $(sel, view); if (b) b.onclick = fn; };
    on('[data-withdraw]', async () => {
      const reason = await promptDialog(`Withdraw ${report.qaNo}`, 'Reason');
      if (!reason) return;
      // The engineer's last edits are saved first, so the withdrawn report keeps them. A reviewer cannot edit it: nothing to save.
      if (editable && await save.flush() === false) return;
      const res = await api(`/api/reports/${id}/withdraw`, { method: 'POST', body: { text: reason } });
      if (res.ok) { toast('Withdrawn'); renderReportForm(view, me, id); } else toast(errorText(res), false);
    });
    on('[data-preview]', async () => { if (await save.flush() !== false) location.hash = `#report/${id}/print`; });
    on('[data-submit]', async () => {
      if (await save.flush() === false) return;
      const res = await api(`/api/reports/${id}/submit`, { method: 'POST' });
      if (res.ok) { toast('Submitted for review'); renderReportForm(view, me, id); } else toast(errorText(res), false);
    });
    on('[data-return]', async () => {
      const note = await promptDialog('Return to engineer', 'What needs to be corrected?');
      if (!note) return;
      const res = await api(`/api/reports/${id}/return`, { method: 'POST', body: { text: note } });
      if (res.ok) { toast('Returned to the engineer'); renderReportForm(view, me, id); } else toast(errorText(res), false);
    });
    on('[data-pass]', async () => {
      const res = await api(`/api/reports/${id}/review`, { method: 'POST' });
      if (res.ok) { toast('Review approved'); renderReportForm(view, me, id); } else toast(errorText(res), false);
    });
    on('[data-authorise]', async () => {
      const what = report.amendOf ? `as an amendment of ${report.amendOfUlr}` : 'with the next ULR';
      const result = state.evaluation.overall === 'FAIL' ? ' as FAIL' : '';
      if (!(await confirmDialog('Sign and issue report?', `The report will be signed by ${me.name} and issued${result} ${what}. Issued reports are locked.`, 'Sign & issue'))) return;
      const res = await api(`/api/reports/${id}/authorise`, { method: 'POST' });
      if (res.ok) { toast('Report issued: ' + res.data.ulr); location.hash = `#report/${id}/print`; } else toast(errorText(res), false);
    });
  }

  draw();
}

function cleanDetails(d) {
  const out = { ...d, instruments: d.instruments.map((i) => ({ ...i, calibratedOn: i.calibratedOn || null, validUntil: i.validUntil || null })) };
  ['requestDate', 'testDate'].forEach((k) => { out[k] = out[k] || null; });
  return out;
}

function page(report, mod, state, editable) {
  const a = report.actions;
  const tests = mod.tests;
  let n = 0;
  return `<div class="ph"><div><a href="${editable ? '#qa/' + report.modality : '#reports/review'}" class="btn ghost sm back">‹ ${esc(editable ? mod.name + ' tests' : 'Pending review')}</a>
      <h2>${esc(mod.name)} QA test <span class="mono muted">${esc(report.qaNo)}</span></h2>
      <p>${statusBadge(report.status)} <span id="overallChip"></span> ${report.amendOf ? badge('info', 'Amendment of ' + report.amendOfUlr) : ''} <span class="xs muted" id="saveState"></span></p>
      <p class="xs muted">${esc([`Entered by ${report.createdByName}`, report.reviewedOn && `Reviewed by ${report.reviewedByName} on ${fmtDate(report.reviewedOn)}`].filter(Boolean).join(' · '))}</p></div>
      <span class="sp"></span>
      ${a.withdraw ? '<button class="btn danger" data-withdraw>Withdraw</button>' : ''}
      <button class="btn" data-preview>Preview report</button>
      ${a.submit ? '<button class="btn pri" data-submit>Submit for review</button>' : ''}
      ${a.review ? '<button class="btn" data-return>Return</button>' : ''}${a.pass && report.evaluation.overall !== 'INCOMPLETE' ? '<button class="btn pri" data-pass>Approve review</button>' : ''}${a.authorise && report.evaluation.overall !== 'INCOMPLETE' ? '<button class="btn pri" data-authorise>Sign &amp; issue</button>' : ''}</div>
    ${report.status === 'RETURNED' && report.reviewNote ? `<div class="banner">Returned by reviewer: ${esc(report.reviewNote)}</div>` : ''}
    ${report.amendReason ? `<div class="banner info">Amendment reason: ${esc(report.amendReason)}</div>` : ''}
    ${report.status === 'WITHDRAWN' ? `<div class="banner">Withdrawn${report.withdrawnByName ? ' by ' + esc(report.withdrawnByName) : ''}: ${esc(report.withdrawnReason || '')}</div>` : ''}
    ${report.retestOf ? `<div class="banner info">Retest of <a href="#report/${report.retestOf}/print" class="mono">${esc(report.retestOfUlr)}</a></div>` : ''}
    <div class="qa-wrap"><nav class="qa-nav pipe" aria-label="Sections">
      <div class="pp-progress"><span><b>0 / 0</b> <small>passed</small></span><i></i></div>
      <a data-jump="sec-details" data-step="details">${NODE}<span class="pp-label">Details</span></a>
      <a data-jump="sec-inst" data-step="inst">${NODE}<span class="pp-label">Instruments</span></a>
      ${tests.map((t) => `<a data-jump="sec-${t.key}" data-step="${t.key}">${NODE}<span class="pp-label">${esc(shortTitle(t))}</span></a>`).join('')}
      <a data-jump="sec-summary" data-step="summary">${NODE}<span class="pp-label">Summary</span></a></nav>
    <div>
      <div class="qcard" id="sec-details"><div class="hd"><h4>Test details</h4></div><div class="bd"><div class="form two">${detailsForm(state.details, editable, mod.name, report.equipmentId, state.choices, report.visitId)}</div></div></div>
      <div class="qcard" id="sec-inst"><div class="hd"><h4>Equipment used during the QA &amp; RPS test</h4></div><div class="bd">${instruments(state.details.instruments, editable, state.details.testDate, state.choices)}</div></div>
      ${editable && state.choices ? lists(state.details, state.choices) : ''}
      ${tests.map((t) => {
        const data = state.readings[t.key];
        const na = data.na || '';
        return `<div class="qcard" id="sec-${t.key}"><div class="hd"><div class="no">${t.key === 'survey' ? 'S' : ++n}</div><h4>${esc(t.title)}</h4><span data-chip="${t.key}"></span>
          ${editable ? `<select class="qi auto" data-na="${t.key}"><option value="">Measured</option>${NA_OPTIONS.map((o) => `<option${o === na ? ' selected' : ''}>${o}</option>`).join('')}</select>` : ''}</div>
          <div class="bd${na ? ' muted-block' : ''}">${BODIES[t.key](cells(t.key, data, editable && !na), t.options)}</div>
          <div class="tol">Tolerance: ${esc(t.tolerance)}</div></div>`;
      }).join('')}
      <div class="qcard" id="sec-summary"><div class="hd"><h4>Summary of results</h4><span id="summaryChip"></span></div><div class="bd" id="summary"></div></div>
    </div></div>`;
}

function shortTitle(t) {
  if (t.key === 'kvptime') return 'kVp & time';
  if (t.key === 'survey') return 'Survey';
  return t.title.replace(/^(Accuracy of |Radiation |Consistency of |Performance of |Effective |Linearity of )/, '').replace(' from Tube Housing and Collimator', '').replace(' from Tube Housing', '');
}

// A test started from a machine keeps that machine's client and serial no., and a test started from a visit keeps
// the visit's request and engineer (the server keeps them too).
const MACHINE_FIXED = new Set(['customerName', 'serialNo']);
const VISIT_FIXED = new Set(['requestNo', 'engineerName']);

/** Today's date in India (the server's "today" for test dates), as yyyy-mm-dd. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

function detailsForm(d, editable, modName, equipmentId, choices, visitId) {
  const ro = editable ? '' : ' readonly disabled';
  const fixed = (k) => (equipmentId && editable && MACHINE_FIXED.has(k) ? ' readonly title="From the machine in the Equipment Register"'
    : visitId && editable && VISIT_FIXED.has(k) ? ' readonly title="From the visit in the Scheduler"' : '');
  const max = (k) => (k === 'testDate' ? ` max="${today()}"` : '');
  // A drop-down from the registers on the fields that have one; a machine-linked test keeps its machine's fields as they are.
  const listOf = (k) => {
    if (!editable || !choices || !DETAIL_LISTS[k]) return '';
    if (equipmentId && (MACHINE_FIXED.has(k) || ['make', 'model'].includes(k))) return '';
    if (visitId && VISIT_FIXED.has(k)) return '';
    return ` data-list="${DETAIL_LISTS[k]}" autocomplete="off"`;
  };
  const input = (k, type = 'text', ph = '') => `<input data-detail="${k}" type="${type}" value="${esc(d[k] ?? '')}" maxlength="${LIMITS[k] || 120}"${ph ? ` placeholder="${esc(ph)}"` : ''}${ro}${fixed(k)}${listOf(k)}${max(k)}>`;
  const req = ' <span class="req">*</span>';
  return DETAIL_FIELDS.map(([k, label, type = 'text', cls = '', ph = '', required]) => {
    if (type === 'equipment') {
      return `<div class="full"><label>Equipment (${esc(modName)})${req}</label><div class="equip-row">${input('make', 'text', 'Make')}${input('model', 'text', 'Model')}${input('serialNo', 'text', 'Serial no.')}</div></div>`;
    }
    const v = d[k] ?? '';
    const field = Array.isArray(type)
      ? `<select data-detail="${k}"${ro}>${type.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`
      : type === 'textarea' ? `<textarea data-detail="${k}" rows="3" maxlength="${LIMITS[k]}"${ro}>${esc(v)}</textarea>`
        : input(k, type, ph);
    return `<div class="${cls}"><label>${esc(label)}${required ? req : ''}</label>${field}</div>`;
  }).join('');
}

const detailsDone = (d) => Boolean(d.customerName && d.serialNo && d.testDate && d.engineerName);

/** Calibration status on the test date, as in the reference: Valid, Due in N days, or Expired. */
function calibration(validUntil, testDate) {
  if (!validUntil) return badge('mut', 'No date');
  const ref = testDate || indianDay(new Date().toISOString());
  const days = Math.round((new Date(validUntil + 'T00:00:00') - new Date(ref + 'T00:00:00')) / 864e5);
  return days < 0 ? badge('bad', 'Expired') : days <= 45 ? badge('warn', `Due in ${days}d`) : badge('ok', 'Valid');
}

/**
 * Instruments are chosen from the instrument register (only those in calibration are offered); their serial no., make
 * and valid-until date are the register's and cannot be typed.
 */
function instruments(list, editable, testDate, choices) {
  const ro = editable ? '' : ' readonly disabled';
  const reg = ' readonly';
  const pick = (x, i) => {
    if (!editable) return `<input class="txt" value="${esc(x.name)}"${ro}>`;
    const offered = (choices ? choices.instruments : []);
    const current = x.instrumentId && !offered.some((o) => o.id === x.instrumentId)
      ? `<option value="${x.instrumentId}" selected disabled>${esc(x.name)}</option>` : '';
    const options = offered.map((o) => `<option value="${o.id}"${o.id === x.instrumentId ? ' selected' : ''}>${esc([o.name, o.serialNo].filter(Boolean).join(' · '))}</option>`).join('');
    return `<select class="qi" data-inst-pick="${i}"><option value=""${x.instrumentId ? '' : ' selected'}>Choose</option>${current}${options}</select>`;
  };
  const row = (x, i) => `<tr><td>${pick(x, i)}</td><td><input class="txt" value="${esc(x.serialNo || '')}"${editable ? reg : ro}></td>
    <td><input class="txt" value="${esc(x.make || '')}"${editable ? reg : ro}></td><td><input type="date" data-inst="${i}|calibratedOn" value="${esc(x.calibratedOn || '')}"${ro}></td>
    <td><input type="date" value="${esc(x.validUntil || '')}"${editable ? reg : ro}></td><td class="inst-status">${calibration(x.validUntil, testDate)}</td>${editable ? `<td><button class="btn sm ghost danger" data-remove-inst="${i}" title="Remove">✕</button></td>` : ''}</tr>`;
  return `<table class="tt"><thead><tr><th>Instrument</th><th>Serial no.</th><th>Make</th><th>Calibrated on</th><th>Valid until</th><th>Status</th>${editable ? '<th></th>' : ''}</tr></thead>
    <tbody>${list.map(row).join('') || `<tr><td colspan="7" class="muted">No instruments added.</td></tr>`}</tbody></table>
    ${editable && list.length < 10 ? '<button class="btn sm add-location" data-add-inst>+ Add instrument</button>' : ''}
    <div class="help">Instruments with expired calibration on the test date cannot be used.</div>`;
}

/* ---------- Drop-downs from the registers ----------
 * Each one is a list under a field that still takes typing, so a value not on the registers is never lost. Choosing
 * a client, machine, request or instrument copies in the details recorded with it, so the report says exactly what the
 * registers say; nothing is copied when a choice is ambiguous (two clients or machines with that name or serial). */

const DETAIL_LISTS = {
  requestNo: 'rc-req', customerName: 'rc-clients', make: 'rc-makes', model: 'rc-models', serialNo: 'rc-serials',
  engineerName: 'rc-eng', placeOfSupply: 'rc-cities'
};

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const only = (list) => (list.length === 1 ? list[0] : null);
const uniq = (values) => [...new Set(values.filter((v) => v && String(v).trim()))].sort((a, b) => String(a).localeCompare(String(b)));
const opt = (value, label = '') => `<option value="${esc(value)}"${label ? ` label="${esc(label)}"` : ''}></option>`;

/** The client the form names now, by name; none when no client or two clients have that name. */
const clientOf = (d, c) => only(c.clients.filter((k) => same(k.name, d.customerName)));

/** The machines the form can choose from: the chosen client's, or every machine of this type. */
const machinesFor = (d, c) => {
  const client = clientOf(d, c);
  return client ? c.machines.filter((m) => m.clientId === client.id) : c.machines;
};

function lists(d, c) {
  const machines = machinesFor(d, c);
  const client = clientOf(d, c);
  const requests = client ? c.requests.filter((r) => r.clientId === client.id) : c.requests;
  const models = d.make ? machines.filter((m) => same(m.make, d.make)) : machines;
  return `<div hidden>
    <datalist id="rc-clients">${c.clients.map((k) => opt(k.name, k.city || '')).join('')}</datalist>
    <datalist id="rc-serials">${machines.map((m) => opt(m.serialNo, [m.make, m.model].filter(Boolean).join(' ') + (client ? '' : ' · ' + m.clientName))).join('')}</datalist>
    <datalist id="rc-makes">${uniq(machines.map((m) => m.make)).map((v) => opt(v)).join('')}</datalist>
    <datalist id="rc-models">${uniq(models.map((m) => m.model)).map((v) => opt(v)).join('')}</datalist>
    <datalist id="rc-req">${requests.map((r) => opt(r.requestNo, `${r.clientName}${r.requestDate ? ' · ' + r.requestDate : ''}`)).join('')}</datalist>
    <datalist id="rc-eng">${c.engineers.map((n) => opt(n)).join('')}</datalist>
    <datalist id="rc-cities">${uniq(c.clients.map((k) => k.city)).map((v) => opt(v)).join('')}</datalist>
  </div>`;
}

/** Sets fields and says whether any of them changed. */
function put(target, values) {
  let changed = false;
  Object.entries(values).forEach(([k, v]) => {
    // Nothing on the register is kept as empty (null), as the form saves an untouched field.
    if ((target[k] ?? '') !== (v ?? '')) { target[k] = v ?? null; changed = true; }
  });
  return changed;
}

const clientFields = (k) => ({
  customerName: k.name, customerAddress: k.address, customerGstin: k.gstin, contactName: k.contactName,
  contactPhone: k.contactPhone, contactDesignation: k.contactDesignation, contactEmail: k.contactEmail, placeOfSupply: k.city
});
const machineFields = (m) => ({ make: m.make, model: m.model, serialNo: m.serialNo, equipmentId: m.aerbEquipmentId, maxKvp: m.maxKvp, maxMas: m.maxMas });
const MACHINE_KEYS = ['make', 'model', 'serialNo', 'equipmentId', 'maxKvp', 'maxMas'];

/** After a drop-down choice in Test details: fills what goes with it. True when something changed. */
export function fillDetails(d, key, c) {
  if (!c) return false;
  if (key === 'customerName') {
    const client = clientOf(d, c);
    if (!client) return false;
    let changed = put(d, clientFields(client));
    // A machine from the register that belongs to another client would not match: it is taken off (it came from the
    // register as it is, so nothing typed is lost); a machine typed by hand stays.
    const machine = only(c.machines.filter((m) => same(m.serialNo, d.serialNo)));
    if (machine && machine.clientId !== client.id && same(machine.make, d.make) && same(machine.model, d.model)) {
      changed = put(d, Object.fromEntries(MACHINE_KEYS.map((k) => [k, '']))) || changed;
    }
    return changed;
  }
  if (key === 'serialNo') {
    const machine = only(machinesFor(d, c).filter((m) => same(m.serialNo, d.serialNo)));
    if (!machine) return false;
    const client = c.clients.find((k) => k.id === machine.clientId);
    return put(d, { ...machineFields(machine), ...(client ? clientFields(client) : {}) });
  }
  if (key === 'requestNo') {
    const request = only(c.requests.filter((r) => same(r.requestNo, d.requestNo)));
    if (!request) return false;
    const client = c.clients.find((k) => k.id === request.clientId);
    // The request's client fills an empty Client; a different client already chosen is left for the user to see.
    return put(d, { requestDate: request.requestDate, ...(client && !d.customerName ? clientFields(client) : {}) });
  }
  return false;
}

/** After an instrument is chosen in a row: its name, serial, make and certificate date from the register. */
export function pickInstrument(rows, i, id, c) {
  const row = rows[+i];
  const found = c && c.instruments.find((x) => x.id === id);
  if (!row) return false;
  if (!found) return put(row, { instrumentId: null, name: '', serialNo: '', make: '', validUntil: '' });
  return put(row, { instrumentId: found.id, name: found.name, serialNo: found.serialNo, make: found.make, validUntil: found.validUntil || '' });
}

/** Updates calculated cells, test chips and the summary from an evaluation. */
function showEvaluation(view, ev) {
  if (!ev) return;
  ev.tests.forEach((t) => {
    Object.entries(t.calcs || {}).forEach(([k, v]) => { const el = $(`[data-calc="${t.key}|${k}"]`, view); if (el) el.textContent = v; });
    const statuses = t.results.map((x) => x.status);
    const st = statuses.includes('FAIL') ? 'FAIL' : statuses.includes('PENDING') ? 'PENDING' : statuses.every((s) => s === 'NA') ? 'NA' : 'PASS';
    const chip = $(`[data-chip="${t.key}"]`, view);
    if (chip) {
      const wrong = st === 'PENDING' && t.results.find((x) => x.status === 'PENDING' && x.measured !== 'Readings not entered');
      chip.innerHTML = resultBadge(st) + (wrong ? ` <span class="reading-wrong" role="alert">${esc(wrong.measured)}</span>` : '');
    }
    const dot = $(`[data-dot="${t.key}"]`, view);
    if (dot) dot.className = 'dot ' + st.toLowerCase();
  });
  $('#overallChip', view).innerHTML = resultBadge(ev.overall);
  $('#summaryChip', view).innerHTML = resultBadge(ev.overall);
  const rows = ev.tests.flatMap((t) => t.results);
  $('#summary', view).innerHTML = `<table class="dt bordered"><thead><tr><th>#</th><th>Parameter</th><th>Specified</th><th>Measured</th><th>Tolerance</th><th>Result</th></tr></thead><tbody>
    ${rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td class="sm">${esc(x.specified)}</td><td class="sm">${esc(x.measured)}</td><td class="xs muted">${esc(x.tolerance)}</td><td>${resultBadge(x.status)}</td></tr>`).join('')}</tbody></table>`;
}
