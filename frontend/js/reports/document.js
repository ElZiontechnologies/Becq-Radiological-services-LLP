// The printable report (A4), in BECQ's format: front page, summary, detailed results and survey page.
import { api, errorText } from './api.js';
import { $, esc, fmtDate, statusBadge, badge, toast, promptDialog } from './ui.js';
import { modality } from './modalities.js';
import { BODIES, cells } from './tests.js';

const PRINTED = { PASS: '<span class="pass">PASS</span>', FAIL: '<span class="fail">FAIL</span>', NA: 'N/A' };

/** The failed report a retest repeats, and the retests of a failed report. */
function retestLinks(rep) {
  const parts = [];
  if (rep.retestOf) parts.push(`Retest of <a href="#report/${rep.retestOf}/print" class="mono">${esc(rep.retestOfUlr)}</a>`);
  if (rep.retests && rep.retests.length) {
    parts.push('Retested by ' + rep.retests.map((t) => `<a href="#report/${t.id}${['ISSUED', 'SUPERSEDED'].includes(t.status) ? '/print' : ''}" class="mono">${esc(t.ulr || t.qaNo)}</a>`).join(', '));
  }
  return parts.length ? `<p class="xs">${parts.join(' · ')}</p>` : '';
}

export async function renderReportDocument(view, me, id) {
  view.innerHTML = '<div class="muted">Loading…</div>';
  const r = await api('/api/reports/' + id);
  if (!r.ok) { view.innerHTML = `<div class="banner">${esc(errorText(r, 'Report not found'))}</div>`; return; }
  const rep = r.data;
  const mod = await modality(rep.modality);
  const issued = ['ISSUED', 'SUPERSEDED'].includes(rep.status);
  const back = issued ? '#reports/issued' : `#report/${id}`;

  view.innerHTML = `<div class="ph no-print"><div><a href="${back}" class="btn ghost sm back">← Back</a>
      <h2>${issued ? `Report <span class="mono">${esc(rep.ulr)}</span>` : 'Report preview (draft)'}</h2>
      <p>${esc(mod.name)} · ${esc(rep.details.customerName || '—')} ${statusBadge(rep.status)} ${issued ? badge('info', rep.reportType + ' v' + rep.version) : ''}</p>${retestLinks(rep)}</div>
      <span class="sp"></span>
      ${rep.actions.amend ? '<button class="btn" data-amend>Create amendment</button>' : ''}
      ${rep.actions.elora ? `<button class="btn" data-elora>${rep.eloraUploadedOn ? '✓ eLORA uploaded ' + fmtDate(rep.eloraUploadedOn) : 'Mark uploaded to eLORA'}</button>` : ''}
      <button class="btn pri" data-print>Print / Save as PDF</button></div>
    <div id="qaPrintArea"><div class="paper-wrap">${pages(rep, mod, issued)}</div></div>`;

  $('[data-print]', view).onclick = () => window.print();
  const amend = $('[data-amend]', view);
  if (amend) amend.onclick = async () => {
    const reason = await promptDialog('Create amendment', 'Reason for the amendment (printed on the report)');
    if (!reason) return;
    const res = await api(`/api/reports/${id}/amend`, { method: 'POST', body: { text: reason } });
    if (res.ok) location.hash = '#report/' + res.data.id; else toast(errorText(res), false);
  };
  const elora = $('[data-elora]', view);
  if (elora) elora.onclick = async () => {
    const res = await api(`/api/reports/${id}/elora`, { method: 'PUT', body: { uploaded: !rep.eloraUploadedOn } });
    if (res.ok) renderReportDocument(view, me, id); else toast(errorText(res), false);
  };
}

/** The printed pages of an issued report, exactly as #report/{id}/print shows them (used by a machine's QR page). */
export const issuedReportPages = (rep, mod) => pages(rep, mod, true);

function pages(rep, mod, issued) {
  const S = rep.settings;
  const d = rep.details;
  const ev = rep.evaluation;
  const ulr = issued ? rep.ulr : '(assigned on authorisation)';
  const watermark = issued ? '' : '<div class="watermark">DRAFT</div>';
  const img = (imgId, cls) => (imgId ? `<img class="${cls}" src="/api/reports/images/${imgId}" alt="">` : `<div class="${cls} blank"></div>`);

  const letterhead = `<div class="lh"><img src="/images/logo.png" alt=""><div class="c"><b>${esc(S.companyName)}</b><span>${S.companyTagline ? '(' + esc(S.companyTagline) + ')' : ''}</span><br>
      <span>${esc(S.companyAddress)}</span><br><span>${esc([S.companyPhone, S.companyEmail, S.companyWebsite].filter(Boolean).join(' · '))}</span></div>
      <div class="ulr"><b>ULR No:</b> <span class="mono">${esc(ulr)}</span>${issued && rep.reportType !== 'Original' ? `<br><b>${esc(rep.reportType)} (v${rep.version})</b>` : ''}</div></div>`;
  const foot = (p) => `<div class="foot"><span>ULR ${esc(ulr)} · ${esc(rep.qaNo)}</span><span>${p}</span></div>`;
  const signature = `<div class="sig"><div><b>Tested, Reported, Reviewed &amp; Authorised By</b><br>${issued ? img(S.signatureImageId, 'sign') : '<div class="sign blank"></div>'}<br>
      Name: ${esc(issued ? rep.authorisedByName : S.signatoryName || '—')}${S.signatoryTitle ? ', ' + esc(S.signatoryTitle) : ''}<br>Designation: ${esc(S.signatoryDesignation)}</div>
      <div class="r">${issued ? img(S.sealImageId, 'seal') : '<div class="seal blank"></div>'}<br>Seal of the Service Agency</div></div>`;
  const overall = ev.overall === 'INCOMPLETE' ? 'Incomplete' : ev.overall;

  const front = `<div class="page">${watermark}${letterhead}
    <table><tr><th class="w22">ULR No</th><td class="mono">${esc(ulr)}</td><th class="w18">Request No</th><td class="mono">${esc(d.requestNo || '—')}</td></tr></table>
    <h1>QUALITY ASSURANCE TEST REPORT FOR DIAGNOSTIC X-RAY EQUIPMENT</h1>
    <table><tr><th colspan="2">Customer Name &amp; Location of Testing Activities</th><th colspan="2">Contact Details of Customer</th></tr>
      <tr><td colspan="2" rowspan="4"><b>${esc(d.customerName || '—')}</b><br>${esc(d.customerAddress || '')}${d.customerGstin ? '<br>GSTIN: ' + esc(d.customerGstin) : ''}</td><td class="w18">Name</td><td>${esc(d.contactName || '—')}</td></tr>
      <tr><td>Phone</td><td>${esc(d.contactPhone || '—')}</td></tr><tr><td>Designation</td><td>${esc(d.contactDesignation || '—')}</td></tr><tr><td>Mail</td><td>${esc(d.contactEmail || '—')}</td></tr></table>
    <table><tr><th class="w20">Equipment Type</th><td>${esc(mod.equipmentType)}</td><th class="w22">Request Date</th><td>${fmtDate(d.requestDate)}</td></tr>
      <tr><th>Make</th><td>${esc(d.make || '—')}</td><th>QA Test Done Date</th><td>${fmtDate(d.testDate)}</td></tr>
      <tr><th>Model</th><td>${esc(d.model || '—')}</td><th>QA Test Next Due Date</th><td>${fmtDate(rep.nextDueDate)}</td></tr>
      <tr><th>Equipment ID</th><td>${esc(d.equipmentId || '—')}</td><th>Report Issuance Date</th><td>${fmtDate(rep.issuedOn)}</td></tr>
      <tr><th>Serial No</th><td>${esc(d.serialNo || '—')}</td><th>Temperature</th><td>${esc(d.temperature ? d.temperature + ' °C' : '—')}</td></tr>
      <tr><th>Max kVp / mAs</th><td>${esc((d.maxKvp || '—') + ' / ' + (d.maxMas || '—'))}</td><th>Humidity</th><td>${esc(d.humidity ? d.humidity + ' %' : '—')}</td></tr>
      <tr><th>Report Type</th><td>${esc(rep.reportType)}</td><th>Place of Supply</th><td>${esc(d.placeOfSupply || '—')}</td></tr>
      <tr><th>Working Condition</th><td>${esc(d.workingCondition || '—')}</td><th>QA &amp; RPS Test Result</th><td><b>${esc(overall.toUpperCase())}</b> (refer the report)</td></tr></table>
    <table><tr><th>QA &amp; RPS Test Standards</th></tr><tr><td>${esc(S.testStandard)}</td></tr></table>
    <h2>Equipment used during the QA &amp; RPS Test</h2>
    <table><tr><th class="w7">S.No</th><th>Equipment</th><th>Equ. S.No</th><th>Make</th><th>Calibration Status</th></tr>
      ${d.instruments.map((x, k) => `<tr><td>${k + 1}</td><td>${esc(x.name)}</td><td>${esc(x.serialNo)}</td><td>${esc(x.make)}</td><td>${fmtDate(x.calibratedOn)} – ${fmtDate(x.validUntil)}</td></tr>`).join('') || '<tr><td colspan="5">—</td></tr>'}</table>
    ${issued && rep.reportType === 'Amendment' ? `<table><tr><th>Amendment</th></tr><tr><td>Supersedes the earlier issue of this ULR. Reason: ${esc(rep.amendReason || '—')}</td></tr></table>` : ''}
    ${signature}
    <div class="notes-row"><div class="notes"><b>Note</b><br>${(S.reportNotes || '').split('\n').filter(Boolean).map((t, i) => `${i + 1}. ${esc(t)}`).join('<br>')}</div>
      ${S.qrImageId ? `<div class="qr"><img src="/api/reports/images/${S.qrImageId}" alt=""><br>Scan QR for BECQ</div>` : ''}</div>
    ${foot('Page 1')}</div>`;

  const results = ev.tests.filter((t) => !t.survey).flatMap((t) => t.results);
  const summary = `<div class="page">${watermark}${letterhead}<h1>SUMMARY OF RADIATION SAFETY PERFORMANCE TEST REPORT</h1>
    <table><tr><th class="w5">Sr.</th><th class="w24">Parameters tested</th><th class="w18">Specified values</th><th class="w18">Measured values</th><th>Tolerance</th><th class="w9">Remarks</th></tr>
      ${results.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td>${esc(x.specified)}</td><td>${esc(x.measured)}</td><td>${esc(x.tolerance)}</td><td>${PRINTED[x.status] || '—'}</td></tr>`).join('')
        || '<tr><td colspan="6">This modality has no performance tests; see the radiation protection survey.</td></tr>'}</table>
    ${d.remarks ? `<table><tr><th>Remarks</th></tr><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    <p>I hereby undertake that all the information provided above is correct and in accordance with the detailed Quality Assurance Report enclosed herewith.</p>
    <table><tr><td class="w50">Place: ${esc(d.placeOfSupply || '—')}<br>Date: ${fmtDate(d.testDate)}</td><td>Name of the Engineer: ${esc(d.engineerName || '—')}<br>Designation: ${esc(d.engineerDesignation || '—')}<br>Name of Service Agency: ${esc(S.companyName)}<br>Seal of Service Agency:</td></tr>
      <tr><td colspan="2">Signature of Institution's Representative:<br><br>Name of Institution: ${esc(d.customerName || '')}<br>Seal of the Institution:</td></tr></table>${foot('Page 2')}</div>`;

  let n = 0;
  const detailTests = mod.tests.filter((t) => t.key !== 'survey');
  const details = detailTests.map((t) => {
    const data = rep.readings[t.key];
    const section = ev.tests.find((x) => x.key === t.key) || { calcs: {} };
    n++;
    return `<div class="detail"><h2>${n}. ${esc(t.title.toUpperCase())}</h2>${data.na ? `<p>${esc(data.na)}</p>` : BODIES[t.key](cells(t.key, data, false, section.calcs), t.options)}
      <div class="tolerance"><b>Tolerance:</b> ${esc(t.tolerance)}</div></div>`;
  }).join('');
  const detailPage = details ? `<div class="page grow">${watermark}${letterhead}<div class="small">Detailed test results · ULR <span class="mono">${esc(ulr)}</span></div>${details}</div>` : '';

  const surveyTest = mod.tests.find((t) => t.key === 'survey');
  let survey = '';
  if (surveyTest) {
    const s = rep.readings.survey;
    const section = ev.tests.find((x) => x.key === 'survey');
    const result = section.results[0];
    survey = `<div class="page">${watermark}${letterhead}<h1>RADIATION PROTECTION SURVEY REPORT</h1>
      <table><tr><th class="w40">Name of the X-ray unit</th><td>${esc([d.make, d.model].filter(Boolean).join(' ') || '—')}</td></tr><tr><th>Date of radiation protection survey</th><td>${fmtDate(d.testDate)}</td></tr>
        <tr><th>Survey meter has valid calibration certificate</th><td>${esc(s.valid || '—')}</td></tr><tr><th>Make &amp; survey meter type</th><td>${esc(s.meter || '—')}</td></tr></table>
      <table><tr><th colspan="2">Equipment settings</th></tr><tr><td class="w40">Applied current (mA)</td><td>${esc(s.ma || '—')}</td></tr><tr><td>Applied voltage (kVp)</td><td>${esc(s.kvp || '—')}</td></tr>
        <tr><td>Exposure time (s)</td><td>${esc(s.time || '—')}</td></tr><tr><td>Workload (mA·min/week)</td><td>${esc(s.workload || '—')}</td></tr></table>
      <table><tr><th>Location</th><th>Category</th><th>Max radiation level (mR/h)</th><th>Max level per week (mR/week)</th></tr>
        ${s.rows.map((x, i) => `<tr><td>${esc(x.n || '—')}</td><td>${x.c === 'worker' ? 'Radiation worker' : 'Member of public'}</td><td>${esc(x.v || '—')}</td><td>${esc(section.calcs['w' + i] || '—')}</td></tr>`).join('')}</table>
      <table><tr><th>Permissible limit</th><th>Result</th></tr><tr><td>Location of radiation worker: 20 mSv in a year (40 mR/week)<br>Location of member of public: 1 mSv in a year (2 mR/week)</td>
        <td>${PRINTED[result.status] || '—'}<br>${esc(result.measured)}</td></tr></table>
      ${signature}<table class="spaced"><tr><td>Signature of Institution's Representative:<br><br>Name of Institution: ${esc(d.customerName || '')}<br>Seal of the Institution:</td></tr></table>
      <p class="end">*** End of the Report ***</p>${foot('Survey')}</div>`;
  }
  return front + summary + detailPage + survey;
}
