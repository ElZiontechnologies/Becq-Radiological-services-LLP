// QA test entry: details, instruments and readings for each test, with live results and autosave.
import { api, errorText } from './api.js';
import { $, $$, esc, resultBadge, statusBadge, badge, toast, confirmDialog, promptDialog, debounce } from './ui.js';
import { modality } from './modalities.js';
import { BODIES, cells } from './tests.js';
import { NODE, paintPipeline, wirePipeline } from './pipeline.js';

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
  if (!report.actions.edit && !report.actions.review && ['ISSUED', 'SUPERSEDED'].includes(report.status)) { location.hash = `#report/${id}/print`; return; }
  const mod = await modality(report.modality);
  const editable = report.actions.edit;
  const state = { details: report.details, readings: report.readings, rowVersion: report.rowVersion, evaluation: report.evaluation, conflict: false };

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
      root.addEventListener('input', (e) => {
        const el = e.target;
        if (el.dataset.path) { const [key, path] = el.dataset.path.split('|'); setPath(state.readings[key], path, el.value); recalc(); save(); }
        else if (el.dataset.detail) { state.details[el.dataset.detail] = el.value; save(); paintPipeline(view, state, detailsDone); }
        else if (el.dataset.inst) { const [i, k] = el.dataset.inst.split('|'); state.details.instruments[+i][k] = el.value; save(); paintPipeline(view, state, detailsDone); }
      });
      root.addEventListener('change', (e) => {
        const el = e.target;
        if (el.dataset.na !== undefined) { state.readings[el.dataset.na].na = el.value || null; save(); recalc.flush(); draw(); }
        else if (el.dataset.path && /\.c$/.test(el.dataset.path)) draw();
        else if (/\|validUntil$/.test(el.dataset.inst || '') || el.dataset.detail === 'testDate') draw();
      });
      root.addEventListener('click', (e) => {
        if (e.target.closest('[data-add-location]')) { state.readings.survey.rows.push({ n: '', c: 'public', v: '' }); save(); draw(); }
        if (e.target.closest('[data-add-inst]')) { state.details.instruments.push({ name: '', serialNo: '', make: '', calibratedOn: '', validUntil: '' }); save(); draw(); }
        const rm = e.target.closest('[data-remove-inst]');
        if (rm) { state.details.instruments.splice(+rm.dataset.removeInst, 1); save(); draw(); }
      });
    }
    $$('[data-jump]', view).forEach((a) => { a.onclick = () => document.getElementById(a.dataset.jump).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    wirePipeline(view);

    const on = (sel, fn) => { const b = $(sel, view); if (b) b.onclick = fn; };
    on('[data-delete]', async () => {
      if (!(await confirmDialog('Delete this draft?', `QA test ${report.qaNo} and all its readings will be removed.`, 'Delete', true))) return;
      save.cancel();
      const res = await api('/api/reports/' + id, { method: 'DELETE' });
      if (res.ok) { toast('Draft deleted'); location.hash = '#qa/' + report.modality; } else toast(errorText(res), false);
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
    on('[data-authorise]', async () => {
      const what = report.amendOf ? `as an amendment of ${report.amendOfUlr}` : 'with the next ULR';
      if (!(await confirmDialog('Authorise and issue report?', `The report will be issued ${what}. Issued reports are locked.`, 'Authorise & issue'))) return;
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
      <p>${statusBadge(report.status)} <span id="overallChip"></span> ${report.amendOf ? badge('info', 'Amendment of ' + report.amendOfUlr) : ''} <span class="xs muted" id="saveState"></span></p></div>
      <span class="sp"></span>
      ${a.edit ? '<button class="btn danger" data-delete>Delete draft</button>' : ''}
      <button class="btn" data-preview>Preview report</button>
      ${a.edit ? '<button class="btn pri" data-submit>Submit for review</button>' : ''}
      ${a.review ? '<button class="btn" data-return>Return</button><button class="btn brand" data-authorise>Authorise &amp; issue</button>' : ''}</div>
    ${report.status === 'RETURNED' && report.reviewNote ? `<div class="banner">Returned by reviewer: ${esc(report.reviewNote)}</div>` : ''}
    ${report.amendReason ? `<div class="banner info">Amendment reason: ${esc(report.amendReason)}</div>` : ''}
    <div class="qa-wrap"><nav class="qa-nav pipe" aria-label="Sections">
      <div class="pp-progress"><span><b>0 / 0</b> <small>passed</small></span><i></i></div>
      <a data-jump="sec-details" data-step="details">${NODE}<span class="pp-label">Details</span></a>
      <a data-jump="sec-inst" data-step="inst">${NODE}<span class="pp-label">Instruments</span></a>
      ${tests.map((t) => `<a data-jump="sec-${t.key}" data-step="${t.key}">${NODE}<span class="pp-label">${esc(shortTitle(t))}</span></a>`).join('')}
      <a data-jump="sec-summary" data-step="summary">${NODE}<span class="pp-label">Summary</span></a></nav>
    <div>
      <div class="qcard" id="sec-details"><div class="hd"><h4>Test details</h4></div><div class="bd"><div class="form two">${detailsForm(state.details, editable, mod.name, report.equipmentId)}</div></div></div>
      <div class="qcard" id="sec-inst"><div class="hd"><h4>Equipment used during the QA &amp; RPS test</h4></div><div class="bd">${instruments(state.details.instruments, editable, state.details.testDate)}</div></div>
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

// A test started from a machine keeps that machine's client and serial no. (the server keeps them too).
const MACHINE_FIXED = new Set(['customerName', 'serialNo']);

function detailsForm(d, editable, modName, equipmentId) {
  const ro = editable ? '' : ' readonly disabled';
  const fixed = (k) => (equipmentId && editable && MACHINE_FIXED.has(k) ? ' readonly title="From the machine in the Equipment Register"' : '');
  const input = (k, type = 'text', ph = '') => `<input data-detail="${k}" type="${type}" value="${esc(d[k] ?? '')}" maxlength="${LIMITS[k] || 120}"${ph ? ` placeholder="${esc(ph)}"` : ''}${ro}${fixed(k)}>`;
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
  const ref = testDate || new Date().toISOString().slice(0, 10);
  const days = Math.round((new Date(validUntil + 'T00:00:00') - new Date(ref + 'T00:00:00')) / 864e5);
  return days < 0 ? badge('bad', 'Expired') : days <= 45 ? badge('warn', `Due in ${days}d`) : badge('ok', 'Valid');
}

function instruments(list, editable, testDate) {
  const ro = editable ? '' : ' readonly disabled';
  const row = (x, i) => `<tr><td><input class="txt" data-inst="${i}|name" value="${esc(x.name)}" maxlength="160"${ro}></td><td><input class="txt" data-inst="${i}|serialNo" value="${esc(x.serialNo)}" maxlength="80"${ro}></td>
    <td><input class="txt" data-inst="${i}|make" value="${esc(x.make)}" maxlength="120"${ro}></td><td><input type="date" data-inst="${i}|calibratedOn" value="${esc(x.calibratedOn || '')}"${ro}></td>
    <td><input type="date" data-inst="${i}|validUntil" value="${esc(x.validUntil || '')}"${ro}></td><td class="inst-status">${calibration(x.validUntil, testDate)}</td>${editable ? `<td><button class="btn sm ghost danger" data-remove-inst="${i}" title="Remove">✕</button></td>` : ''}</tr>`;
  return `<table class="tt"><thead><tr><th>Instrument</th><th>Serial no.</th><th>Make</th><th>Calibrated on</th><th>Valid until</th><th>Status</th>${editable ? '<th></th>' : ''}</tr></thead>
    <tbody>${list.map(row).join('') || `<tr><td colspan="7" class="muted">No instruments added.</td></tr>`}</tbody></table>
    ${editable && list.length < 10 ? '<button class="btn sm add-location" data-add-inst>+ Add instrument</button>' : ''}
    <div class="help">Instruments with expired calibration on the test date cannot be used.</div>`;
}

/** Updates calculated cells, test chips and the summary from an evaluation. */
function showEvaluation(view, ev) {
  if (!ev) return;
  ev.tests.forEach((t) => {
    Object.entries(t.calcs || {}).forEach(([k, v]) => { const el = $(`[data-calc="${t.key}|${k}"]`, view); if (el) el.textContent = v; });
    const statuses = t.results.map((x) => x.status);
    const st = statuses.includes('FAIL') ? 'FAIL' : statuses.includes('PENDING') ? 'PENDING' : statuses.every((s) => s === 'NA') ? 'NA' : 'PASS';
    const chip = $(`[data-chip="${t.key}"]`, view);
    if (chip) chip.innerHTML = resultBadge(st);
    const dot = $(`[data-dot="${t.key}"]`, view);
    if (dot) dot.className = 'dot ' + st.toLowerCase();
  });
  $('#overallChip', view).innerHTML = resultBadge(ev.overall);
  $('#summaryChip', view).innerHTML = resultBadge(ev.overall);
  const rows = ev.tests.flatMap((t) => t.results);
  $('#summary', view).innerHTML = `<table class="dt bordered"><thead><tr><th>#</th><th>Parameter</th><th>Specified</th><th>Measured</th><th>Tolerance</th><th>Result</th></tr></thead><tbody>
    ${rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td class="sm">${esc(x.specified)}</td><td class="sm">${esc(x.measured)}</td><td class="xs muted">${esc(x.tolerance)}</td><td>${resultBadge(x.status)}</td></tr>`).join('')}</tbody></table>`;
}
