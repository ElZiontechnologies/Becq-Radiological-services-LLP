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

/** A date as the reports print it: 18-11-2026. */
const dmy = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('-') : '');
/** A calibration date: 21.06.2025. */
const dotted = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '');
/** Several values in one summary cell, one per line. */
const lines = (text) => esc(text || '').split(/ · |, /).join('<br>');

/** Rough height of a detailed test, in table rows, to fill the detail pages without measuring them. */
const weight = (html) => 5 + (html.match(/<tr/g) || []).length + (html.match(/class="params"/g) || []).length * 2;
const DETAIL_PAGE_ROWS = 40;
/** A table row with nothing entered in any cell (a spare row of the entry form): not printed. */
const EMPTY_ROW = /<tr>(?:\s*<td[^>]*>\s*(?:<span class="v">—<\/span>|<span data-calc="[^"]*">—<\/span>|—)\s*<\/td>)+\s*<\/tr>/g;

/** Values of the detailed tests wrapped, so the printed parameters read "FFD (cm) = 100". */
function printCells(key, data, calcs) {
  const c = cells(key, data, false, calcs);
  const input = c.input.bind(c);
  const select = c.select.bind(c);
  return { ...c, input: (...a) => `<span class="v">${input(...a)}</span>`, select: (...a) => `<span class="v">${select(...a)}</span>` };
}

function pages(rep, mod, issued) {
  const S = rep.settings;
  const d = rep.details;
  const ev = rep.evaluation;
  const ulr = issued ? rep.ulr : '(assigned on authorisation)';
  const watermark = issued ? '' : '<div class="watermark">DRAFT</div>';
  const img = (imgId, cls) => (issued && imgId ? `<img class="${cls}" src="/api/reports/images/${imgId}" alt="">` : `<div class="${cls} blank"></div>`);
  const signatory = [S.signatoryName, S.signatoryTitle].filter(Boolean).join(', ');
  const overall = ev.overall === 'INCOMPLETE' ? 'INCOMPLETE' : ev.overall;
  const ulrBox = `<table class="ulrbox"><tr><th>ULR NO:</th><td>${esc(ulr)}</td></tr></table>`;
  const sealFoot = issued && S.sealImageId ? `<img class="seal" src="/api/reports/images/${S.sealImageId}" alt="">` : '';
  const institution = `<div class="instn">Signature of Institution's Representative:<br>Name of Institution:<br>Seal of the Institution:</div>`;
  const authorised = (place) => `<div class="auth"><div class="pd">Place : ${esc(place || '')}<br>Date : ${dmy(d.testDate)}</div>
    <div class="who"><div class="sigline">Reviewed &amp; Authorized Signature : ${img(S.signatureImageId, 'sign')}</div>
      <table class="kv"><tr><td>Name of the Engineer</td><td>: ${esc(signatory)}</td></tr><tr><td>Designation</td><td>: ${esc(S.signatoryDesignation || '')}</td></tr>
      <tr><td>Name of Service Agency</td><td>: ${esc(S.companyName)}</td></tr><tr><td>Seal of Service Agency</td><td>: ${img(S.sealImageId, 'seal')}</td></tr></table></div></div>`;

  const letterhead = `<div class="lh"><img class="logo" src="/images/logo.png" alt="">
      <div class="c"><b>${esc(S.companyName)}</b>${S.companyTagline ? `<i>(${esc(S.companyTagline)})</i>` : ''}<span>${esc(S.companyAddress)}</span>
        <span>${[S.companyPhone ? 'Ph: ' + esc(S.companyPhone) : '', S.companyEmail ? 'Email: ' + esc(S.companyEmail) : ''].filter(Boolean).join('&nbsp; ')}</span>
        ${S.companyGstin ? `<span>GST No: ${esc(S.companyGstin)}</span>` : ''}</div>
      <div class="nabl">${S.nablImageId ? `<img src="/api/reports/images/${S.nablImageId}" alt="">` : ''}${S.nablCertificate ? `<b>${esc(S.nablCertificate)}</b>` : ''}</div></div>`;

  const types = ['Original', 'Correction', 'Amendment'];
  const reportType = types.map((t) => (t === rep.reportType ? esc(t) : `<s>${esc(t)}</s>`)).join(' /');
  const instruments = d.instruments.map((x, k) => `<tr><td class="c">${k + 1}</td><td>${esc(x.name)}</td><td class="c">${esc(x.serialNo)}</td><td class="c">${esc(x.make)}</td>
      <td class="c">${x.calibratedOn || x.validUntil ? `${dotted(x.calibratedOn)}-${dotted(x.validUntil)}` : ''}</td></tr>`).join('');

  const front = (no, of) => `<div class="page">${watermark}${letterhead}
    <table class="fp"><tr><td class="w14">ULR NO</td><td class="w40 c">${esc(ulr)}</td><td class="w18">Request No</td><td class="c">${esc(d.requestNo || '')}</td></tr>
      <tr><td colspan="4" class="title">QUALITY ASSURANCE TEST REPORT FOR DIAGNOSTIC X RAY EQUIPMENT</td></tr>
      <tr><td colspan="2" class="cust"><b>Customer Name &amp; Location of Testing Activities:</b><span class="v">${esc(d.customerName || '')}</span><span class="v">${esc(d.customerAddress || '')}</span></td>
        <td colspan="2" class="cust"><b>Contact Details of Customer;</b><b>Name : <span class="v">${esc(d.contactName || '')}</span></b><b>Phone Number: <span class="v">${esc(d.contactPhone || '')}</span></b>
          <b>Designation : <span class="v">${esc(d.contactDesignation || '')}</span></b><b>Mail : <span class="v">${esc(d.contactEmail || '')}</span></b></td></tr></table>
    <table class="fp eq"><tr><td class="w14">Equipment Type</td><td class="v w40">${esc(mod.equipmentType)}</td><td class="w18">Request Date</td><td class="v">${dmy(d.requestDate)}</td></tr>
      <tr><td>Make</td><td class="v">${esc(d.make || '')}</td><td>QA Test Done Date</td><td class="v">${dmy(d.testDate)}</td></tr>
      <tr><td>Model</td><td class="v">${esc(d.model || '')}</td><td>QA Test Next Due Date</td><td class="v">${rep.nextDueDate ? dmy(rep.nextDueDate) : '—'}</td></tr>
      <tr><td>Equipment Id</td><td class="v">${esc(d.equipmentId || '')}</td><td>Report Issuance Date</td><td class="v">${dmy(rep.issuedOn)}</td></tr>
      <tr><td>Serial No</td><td class="v">${esc(d.serialNo || '')}</td><td>Temperature</td><td class="v">${d.temperature ? esc(d.temperature) + '<sup>o</sup>C' : ''}</td></tr>
      <tr><td>Max&nbsp; kVp / mAs</td><td class="v">${esc([d.maxKvp, d.maxMas].filter(Boolean).join('/'))}</td><td>Humidity</td><td class="v">${d.humidity ? esc(d.humidity) + '%' : ''}</td></tr>
      <tr><td>Report Type</td><td class="v">${reportType}</td><td>Place Of Supply</td><td class="v">${esc(d.placeOfSupply || '')}</td></tr>
      <tr><td colspan="2" class="b">Working Condition of Machine: <span class="v">${esc(d.workingCondition || '')}</span></td><td class="b r">QA &amp; RPS Test Conditions</td>
        <td class="v">${esc(overall)} (Refer the Report)</td></tr>
      <tr><td colspan="4" class="b">QA &amp; RPS Test Standards:</td></tr><tr><td colspan="4">${esc(S.testStandard)}</td></tr>
      <tr><td colspan="4" class="b c">Equipment used during the QA &amp; RPS Test</td></tr></table>
    <table class="fp inst"><tr><th class="w9">S.NO</th><th>EQUIPMENT</th><th class="w18">EQU.S.NO</th><th class="w14">MAKE</th><th class="w22">Calibration Status</th></tr>${instruments}</table>
    ${issued && rep.reportType === 'Amendment' ? `<table class="fp"><tr><td><b>Amendment:</b> supersedes the earlier issue of this ULR. Reason: ${esc(rep.amendReason || '')}</td></tr></table>` : ''}
    <table class="fp sg"><tr><td colspan="2">Tested ,Reported, Reviewed &amp; Authorized By</td><td class="w22">(Signature)</td><td class="w22">Seal of the Institution</td></tr>
      <tr><td class="w14">Name</td><td class="b">${esc(signatory)}</td><td rowspan="2" class="c">${img(S.signatureImageId, 'sign')}</td><td rowspan="2" class="c">${img(S.sealImageId, 'seal')}</td></tr>
      <tr><td>Designation</td><td class="b">${esc(S.signatoryDesignation || '')}</td></tr></table>
    <table class="fp notes"><tr><td class="b">Note</td><td class="w22 c">Scan QR for BECQ</td></tr>
      <tr><td>${(S.reportNotes || '').split('\n').filter(Boolean).map((t, i) => `<div>${i + 1}. ${esc(t)}</div>`).join('')}</td>
        <td class="c">${S.qrImageId ? `<img class="qr" src="/api/reports/images/${S.qrImageId}" alt="">` : ''}</td></tr></table>
    ${pageNo(no, of)}</div>`;

  const results = ev.tests.filter((t) => !t.survey).flatMap((t) => t.results);
  const summary = (no, of) => `<div class="page">${watermark}${ulrBox}<div class="heading">B. SUMMARY OF RADIATION SAFETY PERFORMANCE TEST REPORT:</div>
    <table class="fp sum"><tr><th class="w7">Sr. No.</th><th class="w24">Parameters tested</th><th class="w14">Specified values</th><th class="w14">Measured values</th><th>Tolerance</th><th class="w9">Remarks</th></tr>
      ${results.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.name)}</td><td class="c">${lines(x.specified)}</td><td class="c b">${lines(x.measured)}</td><td class="c b">${esc(x.tolerance)}</td><td class="c b">${PRINTED[x.status] || '—'}</td></tr>`).join('')
        || '<tr><td colspan="6">This modality has no performance tests; see the radiation protection survey.</td></tr>'}</table>
    ${d.remarks ? `<table class="fp"><tr><td><b>Remarks:</b> ${esc(d.remarks)}</td></tr></table>` : ''}
    <p class="undertake">I hereby undertake that all the information provided above is correct and in accordance with the detailed Quality Assurance Report enclosed herewith.</p>
    ${authorised(d.placeOfSupply)}${institution}${pageNo(no, of)}</div>`;

  // Detailed tests, packed into pages in order.
  const blocks = mod.tests.filter((t) => t.key !== 'survey').map((t, i) => {
    const data = rep.readings[t.key];
    const section = ev.tests.find((x) => x.key === t.key) || { calcs: {} };
    const html = `<div class="detail"><h2><span>${i + 1}</span>${esc(t.title.toUpperCase().replace(/\bMA(S?)\b/g, 'mA$1'))}</h2>${data.na ? `<p>${esc(data.na)}</p>` : BODIES[t.key](printCells(t.key, data, section.calcs), t.options)}
      <div class="tolerance"><b>Tolerence:</b> ${esc(t.tolerance)}</div></div>`;
    const printed = html.replace(EMPTY_ROW, '');
    return { html: printed, rows: weight(printed) };
  });
  const detailGroups = [];
  blocks.forEach((b) => {
    const last = detailGroups[detailGroups.length - 1];
    if (last && last.rows + b.rows <= DETAIL_PAGE_ROWS) { last.html += b.html; last.rows += b.rows; } else detailGroups.push({ ...b });
  });
  const detail = (group) => (no, of) => `<div class="page">${watermark}${ulrBox}${group.html}<div class="pseal">${sealFoot}</div>${pageNo(no, of)}</div>`;

  const surveyTest = mod.tests.find((t) => t.key === 'survey');
  let survey = null;
  if (surveyTest) {
    const s = rep.readings.survey;
    const section = ev.tests.find((x) => x.key === 'survey');
    // The highest level of each kind of location, with its weekly level.
    const highest = (kind) => s.rows.map((x, i) => ({ ...x, i, level: Number(x.v) })).filter((x) => x.c === kind && String(x.v).trim() !== '' && Number.isFinite(x.level))
      .sort((a, b) => b.level - a.level)[0];
    const formula = (x) => (x ? `<table class="frac"><tr><td rowspan="2" class="lbl">Maximum Radiation<br>level/ week (mR/week)</td><td rowspan="2">=</td>
        <td class="num">${esc(s.workload || '')} mAmin/week X&nbsp;&nbsp; ${esc(x.v)}&nbsp; Max Radiation level (mR/hr)</td></tr>
        <tr><td class="den">60 X&nbsp;&nbsp; ${esc(s.ma || '')}&nbsp;&nbsp; mA used for measurement</td></tr></table>` : '');
    const worker = highest('worker');
    const pub = highest('public');
    survey = (no, of) => `<div class="page">${watermark}<div class="svhead"><b>RADIATION PROTECTION SURVEY REPORT</b>${ulrBox}</div>
      <table class="kv sv"><tr><td>Name of the X - Ray Unit</td><td class="b">${esc(d.model || d.make || '')}</td></tr>
        <tr><td>Date of Radiation Protection Survey</td><td>${dmy(d.testDate)}</td></tr>
        <tr><td>Whether Radiation Survey Meter used for<br>the survey has valid caliberation certificate :</td><td><span class="yn">${s.valid === 'No' ? 'Yes/<b>No</b>' : '<b>Yes</b>/No'}</span></td></tr>
        <tr><td>Make &amp; Survey Meter Type</td><td>${esc(s.meter || '')}</td></tr></table>
      <div class="b">Equipment Settings :-</div>
      <table class="kv sv set"><tr><td>Applied Current (mA)</td><td>:</td><td>${esc(s.ma || '')}</td><td>mA</td></tr><tr><td>Applied Voltage (kVp)</td><td>:</td><td>${esc(s.kvp || '')}</td><td>kVp</td></tr>
        <tr><td>Exposure time (s)</td><td>:</td><td>${esc(s.time || '')}</td><td>sec</td></tr><tr><td>Workload</td><td>:</td><td>${esc(s.workload || '')}</td><td>mAmin/week</td></tr></table>
      <div class="ask">Provide the measured maximum radiation levels (mR/hr) at different locations</div>
      <table class="fp loc"><tr><th>Location</th><th>Max. Radiation level (mR/hr)</th></tr>
        ${s.rows.map((x) => `<tr><td class="c">${esc(x.n || '')}</td><td class="c">${esc(x.v || 'NA')}</td></tr>`).join('')}</table>
      ${formula(worker)}${formula(pub)}
      <table class="kv res">${worker ? `<tr><td>Maximum radiation level/week (${esc(worker.n)})</td><td>=</td><td class="b">${esc(section.calcs['w' + worker.i] || '')}</td><td>mR/week</td></tr>` : ''}
        ${pub ? `<tr><td>Maximum radiation level/week (${esc(pub.n)})</td><td>=</td><td class="b">${esc(section.calcs['w' + pub.i] || '')}</td><td>mR/week</td></tr>` : ''}</table>
      <div class="limit"><b>Permissible Limit</b><br><b>For Location of Radiation Worker: 20 mSv in a year (40 mR/week)</b><br><b>For Location of Member of Public: 1 mSv in a year ( 2 mR/week)</b></div>
      ${authorised(d.placeOfSupply)}${institution}${pageNo(no, of)}<p class="end">*End of The Report*</p></div>`;
  }

  const all = [front, summary, ...detailGroups.map(detail), ...(survey ? [survey] : [])];
  return all.map((p, i) => p(i + 1, all.length)).join('');
}

const pageNo = (no, of) => `<div class="pno">Page ${no} of ${of}</div>`;
