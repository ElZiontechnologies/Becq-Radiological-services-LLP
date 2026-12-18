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

// The report pages sit inside the app's layout, where a named @page cannot reach them, and the invoices' 12 mm page
// margin would push every page's foot onto a page of its own: while a report prints, the paper has no margin.
addEventListener('beforeprint', () => {
  if (document.getElementById('qaPrintArea') && !document.getElementById('qaPageStyle')) document.head.insertAdjacentHTML('beforeend', '<style id="qaPageStyle">@page { size: A4; margin: 0; }</style>');
});
addEventListener('afterprint', () => { const st = document.getElementById('qaPageStyle'); if (st) st.remove(); });

export async function renderReportDocument(view, me, id, loaded = null) {
  view.innerHTML = '<div class="muted">Loading…</div>';
  const r = loaded ? { ok: true, data: loaded } : await api('/api/reports/' + id);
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
  fitDetailPages(view);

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

/**
 * Fills each detail page with the detailed tests, in order, before starting the next one, by measuring them as laid out on
 * screen (A4 width), then numbers all the pages again. A test is never split; one taller than a page keeps a page to itself.
 */
export function fitDetailPages(root) {
  const pages = [...root.querySelectorAll('.page.dp')];
  if (!pages.length) return;
  const blocks = pages.flatMap((p) => [...p.querySelectorAll(':scope > .detail')]);
  const first = pages[0];
  const shell = first.cloneNode(true);
  shell.querySelectorAll(':scope > .detail').forEach((b) => b.remove());
  const mm = first.offsetWidth / 210;
  if (!mm) return;
  pages.slice(1).forEach((p) => p.remove());
  // The seal at the foot is stamped over the content; only the page number keeps its room.
  const foot = first.querySelector('.pno').offsetHeight;
  const limit = 297 * mm - 12 * mm - foot - 3 * mm;
  let page = first;
  const place = (b) => page.insertBefore(b, page.querySelector('.pseal'));
  blocks.forEach((b) => {
    place(b);
    if (page.querySelectorAll(':scope > .detail').length > 1 && b.getBoundingClientRect().bottom - page.getBoundingClientRect().top > limit) {
      const next = shell.cloneNode(true);
      page.after(next);
      page = next;
      place(b);
    }
  });
  const all = [...root.querySelectorAll('.page')];
  all.forEach((p, i) => { const no = p.querySelector('.pno'); if (no) no.textContent = `Page ${i + 1} of ${all.length}`; });
}

/** A date as the reports print it: 18/11/2026. */
const dmy = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
/** The test standards with the AERB code in bold, as on the sheets. */
const standard = (text) => esc(text || '').replace(/AERB\/[A-Z0-9/-]+(?:,\s*\d{4})?/g, (m) => `<b>${m}</b>`);
/** A calibration date: 21.06.2025. */
const dotted = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '');
/** Several values in one summary cell, one per line. */
const lines = (text) => esc(text || '').split(/ · |, /).join('<br>');

/** Rough height of a detailed test, in table rows, to fill the detail pages without measuring them. */
const weight = (html) => 5 + (html.match(/<tr/g) || []).length + (html.match(/class="params"/g) || []).length * 2;
const DETAIL_PAGE_ROWS = 40;

/** Values of the detailed tests wrapped, so the printed parameters read "FFD (cm) = 100". */
function printCells(key, data, calcs) {
  const c = cells(key, data, false, calcs);
  const input = c.input.bind(c);
  const select = c.select.bind(c);
  return { ...c, input: (...a) => `<span class="v">${input(...a)}</span>`, select: (...a) => `<span class="v">${select(...a)}</span>` };
}

/* ---------- Detailed tests, laid out as BECQ's Excel sheets. Values only: every result is the server's. ---------- */

const val = (x) => (x == null || String(x).trim() === '' ? '—' : esc(x));
const range = (n) => [...Array(n).keys()];
/** The operating parameters as one boxed row: "FFD (cm) = 100 | kVp = 60". */
const ops = (list, right = false) => {
  const shown = list.filter(([, v]) => v != null && String(v).trim() !== '');
  return shown.length ? `<table class="ops${right ? ' right' : ''}"><tr>${shown.map(([k, v]) => `<th>${k} = ${esc(v)}</th>`).join('')}</tr></table>` : '';
};
/** The worst result of a test: FAIL over PENDING over PASS; NA only when every result is NA. */
const verdict = (results) => {
  const st = results.map((r) => r.status);
  const worst = st.includes('FAIL') ? 'FAIL' : st.includes('PENDING') ? 'PENDING' : st.every((x) => x === 'NA') ? 'NA' : 'PASS';
  return PRINTED[worst] || '—';
};
/** A measured station of a kVp row; a row may hold fewer stations than the table shows. */
const station = (row, s) => (row.m && row.m[s]) || {};
/** "Maximum leakage = workload X level / 60 X current", as the sheets write the working. */
const working = (label, top, bottom) => `<table class="frac"><tr><td rowspan="2" class="lbl">${label}</td><td rowspan="2">=</td><td class="num">${top}</td></tr>
  <tr><td class="den">${bottom}</td></tr></table>`;

/** Dental modalities: the sheets print both dental leakage limits. */
const DENTAL = ['IOPA', 'OPG', 'CBCT'];
/** Modalities whose sheets head the consistency's second column mA, not mAs. */
const PER_MA = ['CARM', 'IOPA', 'OPG', 'CBCT'];
const HVL_LINES = ['First HVL at 30 kVp ≥ 0.3 mm of Al', 'First HVL at 40 kVp ≥ 0.4 mm of Al', 'First HVL at 50 kVp ≥ 0.5 mm of Al'];
/** Headings the sheets word differently from the result's name. */
const TITLES = { hvlm: 'Total Filteration and Aluminium Equivalence of the Compression Device' };
/** The limits in the leakage tolerance, "Leakage < 1 mGy (114.0 mR) …" → ['1', '114']. */
const leakLimit = (tol) => { const m = /<\s*([\d.]+) mGy \(([\d.]+) mR\)/.exec(tol || ''); return m ? [m[1], m[2].replace(/\.0$/, '')] : null; };
/** The leakage tolerance as the detailed sheets word it. */
const leakTolerance = (t, o, mod) => {
  const lim = leakLimit(t.tolerance);
  if (DENTAL.includes(mod)) return 'Maximum leakage radiation level at 1 meter from the focus shall be less than 1 mGy (114 mR) in one hour for Dental (OPG)/ Dental CBCT equipment.<br>'
    + 'Maximum leakage radiation level at 1 meter from the focus shall be less than 0.25mGy (25 mR) in one hour for dental (intra-oral) equipment.';
  if (!lim) return esc(t.tolerance);
  return o.at5cm ? `The leakage radiation averaged over an area of 10 cm2, with no linear dimension greater than 20 cm and located at 5 cm from any point on the external surface of X-ray tube housing does not exceed ${lim[0]} mGy in one hour`
    : `Maximum leakage radiation level at 1 meter from the focus shall be less than ${lim[0]} mGy (${lim[1]} mR) in one hour`;
};
/** A result's tolerance as the summary sheets word it. */
const summaryTolerance = (key, tol, mod) => {
  if (key === 'leakage') {
    if (DENTAL.includes(mod)) return '[For Dental (Intra-oral)] Leakage &lt; 0.25 mGy in one hour<br>[For Dental (Extra-oral)] Leakage &lt; 1 mGy in one hour';
    const lim = leakLimit(tol);
    if (lim) return mod === 'MAMMO' ? `&lt; ${lim[0]} mGy (${lim[1]} mR) in one hour` : `Leakage &lt; ${lim[0]} mGy (${lim[1]} mR ) in one hour`;
  }
  if (key === 'hvlm') return 'Tolerence :<br>' + HVL_LINES.map((x) => '•&nbsp; ' + esc(x)).join('<br>');
  return esc(tol);
};
/** Output per mAs (or mA) of a consistency row, to 3 places as the sheets show it. */
const perUnit = (avg, per) => {
  const a = Number(avg);
  const m = Number(per);
  return String(avg ?? '').trim() !== '' && Number.isFinite(a) && m > 0 ? (a / m).toFixed(3) : '—';
};

const PRINT = {
  congruence: (d, c, R) => ops([['FFD (cm)', d.ffd], ['kVp', d.kvp], ['mAs', d.mas]]) +
    `<table class="fp"><tr><th colspan="5">Shift in the edges of the radiation field</th></tr>
      <tr><th>Dimensions (cm)</th><th>Observed Shift</th><th>% of FFD</th><th>Tolerence</th><th>Remarks</th></tr>
      <tr><td class="c">Ι X Ι + Ι X’ Ι</td><td class="c">${val(d.x)}</td><td class="c">${val(c.px)}</td><td class="c b">2% of FFD</td><td rowspan="2" class="c b">${verdict(R)}</td></tr>
      <tr><td class="c">Ι Y Ι + Ι Y’ Ι</td><td class="c">${val(d.y)}</td><td class="c">${val(c.py)}</td><td class="c b">2% of FFD</td></tr></table>`,

  beam: (d, c, R, t) => ops([['FFD (cm)', d.ffd], ['kVp', d.kvp], ['mAs', d.mas]]) +
    `<table class="fp"><tr><td colspan="3">Observe the images of the two steel balls on the radiograph and evaluate tilt in the central beam.</td></tr>
      <tr><td class="c">Observed Tilt</td><td class="c">${d.tilt ? esc(d.tilt) + '°' : '—'}</td><td class="c">Remarks</td></tr>
      <tr><td colspan="2" class="b">Tolerance : Central Beam Alignment ${esc(t.tolerance.replace(/^Tilt\s*/, ''))}</td><td class="c b">${verdict(R)}</td></tr></table>`,

  focal: (d, c, R, t) => ops([['FFD (cm)', d.ffd]]) +
    `<table class="fp"><tr><th class="w18"></th><th>Stated value of Focal Spot Size (mm x mm)</th><th>Measured value of Focal Spot Size (mm x mm)</th><th class="w24">Tolerence:</th><th class="w9">Remarks</th></tr>
      <tr><td class="c b">Small Focus</td><td class="c">${d.ss ? `${esc(d.ss)} mm X ${esc(d.ss)} mm` : '—'}</td><td class="c">${d.sm ? `${esc(d.sm)} mm x ${esc(d.sm)} mm` : '—'}</td>
        <td rowspan="2" class="b">${t.tolerance.split(' · ').map((x, i) => `${i + 1}. ${esc(x)}`).join('<br>')}</td><td rowspan="2" class="c b">${verdict(R)}</td></tr>
      <tr><td class="c b">Large Focus</td><td class="c">${d.ls ? `${esc(d.ls)} mm X ${esc(d.ls)} mm` : '—'}</td><td class="c">${d.lm ? `${esc(d.lm)} mm x ${esc(d.lm)} mm` : '—'}</td></tr></table>`,

  /** Operating potential and irradiation time; the total filtration joins the same table when it follows (as in the sheets). */
  kvptime: (d, c, R, t, f) => {
    const timed = d.timeApplies === 'Measured';
    const rows = d.rows.map((x, r) => ({ x, r })).filter(({ x }) => x.kvp || x.time || (x.m || []).some((m) => m && (m.kv || m.t)));
    const stations = range(3).filter((s) => (d.st && d.st[s]) || rows.some(({ x }) => station(x, s).kv || station(x, s).t));
    const cols = 4 + stations.length * 2 + 1;
    const time = (x) => (timed ? val(x) : 'NA');
    const tol = R.map((r) => `Tolerence for ${/time/i.test(r.name) ? 'Irradiation Time' : 'kVp'} : ${esc(r.tolerance)}`).join('&nbsp;&nbsp;&nbsp;&nbsp;');
    return ops([['FFD (cm)', d.ffd]], true) +
      `<table class="fp"><tr><th rowspan="3">Applied kVp</th><th rowspan="3">Set Time (s)</th><th colspan="${stations.length * 2 + 2}">Measured values</th><th rowspan="3">Remarks</th></tr>
        <tr>${stations.map((s) => `<th colspan="2">${val(d.st && d.st[s])}</th>`).join('')}<th rowspan="2">Avg Value</th><th rowspan="2">Avg Time</th></tr>
        <tr>${stations.map(() => '<th>kVp</th><th>Time (s)</th>').join('')}</tr>
        ${rows.map(({ x, r }, i) => `<tr><td class="c">${val(x.kvp)}</td><td class="c">${time(x.time)}</td>${stations.map((s) => `<td class="c">${val(station(x, s).kv)}</td><td class="c">${time(station(x, s).t)}</td>`).join('')}
          <td class="c">${val(c['a' + r])}</td><td class="c">${timed ? val(c['t' + r]) : 'NA'}</td>${i === 0 ? `<td rowspan="${rows.length}" class="c b">${verdict(R)}</td>` : ''}</tr>`).join('')}
        <tr><td colspan="${cols}" class="b">${tol}</td></tr>
        ${f && f.d.na ? `<tr><td colspan="${cols}">Total Filteration: ${esc(f.d.na)}</td></tr>` : ''}
        ${f && !f.d.na ? `<tr><td colspan="${cols}">Total Filteration (measurement at ${esc(f.d.kvp || '')} kVp): &nbsp; ${val(f.d.tf)} mm of Al${f.d.hvl ? ` &nbsp;&nbsp;&nbsp; HVL : ${esc(f.d.hvl)} mm of Al` : ''} &nbsp;&nbsp; <b>${verdict(f.R)}</b></td></tr>
          <tr><td colspan="${cols}" class="b">Tolerence for Minimum Total Filteration: ${esc(f.t.tolerance)}</td></tr>` : ''}</table>`;
  },

  filtration: (d, c, R, t) => ops([['Measured at kVp', d.kvp]]) +
    `<table class="fp"><tr><td>Total Filteration (measurement at ${esc(d.kvp || '')} kVp): &nbsp; ${val(d.tf)} mm of Al${d.hvl ? ` &nbsp;&nbsp;&nbsp; HVL : ${esc(d.hvl)} mm of Al` : ''}</td><td class="c b w9">${verdict(R)}</td></tr>
      <tr><td colspan="2" class="b">Tolerence for Minimum Total Filteration: ${esc(t.tolerance)}</td></tr></table>`,

  linearity: (d, c, R, t, f, o) => {
    const timer = o.unit === 'Timer';
    const unit = esc(o.readingUnit || 'mGy');
    const rows = d.rows.map((x, r) => ({ x, r })).filter(({ x }) => x.x || x.r.some(Boolean));
    return ops([['FFD (cm)', d.ffd], ['kVp', d.kvp], [timer ? 'mA' : 'Time', d.time ? d.time + (timer ? '' : 'sec') : '']]) +
      `<table class="fp"><tr><th rowspan="2">${timer ? 'Time (s)' : esc(o.unit) + ' Applied'}</th><th colspan="3">Radiation Output (${unit})</th><th rowspan="2">Average Output (${unit})</th>
        <th rowspan="2">${unit}/${timer ? 's' : esc(o.unit)}</th><th rowspan="2">Coefficient of Linearity (CoL)</th><th rowspan="2">Remarks</th></tr><tr><th>1</th><th>2</th><th>3</th></tr>
        ${rows.map(({ x, r }, i) => `<tr><td class="c">${val(x.x)}</td>${range(3).map((k) => `<td class="c">${val(x.r[k])}</td>`).join('')}<td class="c">${val(c['m' + r])}</td><td class="c">${val(c['q' + r])}</td>
          ${i === 0 ? `<td rowspan="${rows.length}" class="c b">${val(c.col)}</td><td rowspan="${rows.length}" class="c b">${verdict(R)}</td>` : ''}</tr>`).join('')}
        <tr><td colspan="8" class="c b">CoL = (Xmax - Xmin) ÷ (Xmax + Xmin)<br><br>Tolerence : ${esc(t.tolerance)}</td></tr></table>`;
  },

  consistency: (d, c, R, t, f, o, ctx) => {
    const n = o.readings || 3;
    const unit = esc(o.readingUnit || 'mGy');
    const per = PER_MA.includes(ctx.mod) ? 'mA' : 'mAs';
    const rows = d.rows.map((x, r) => ({ x, r })).filter(({ x }) => x.r.some(Boolean));
    return ops([['FFD (cm)', d.ffd]], true) +
      `<table class="fp"><tr><th rowspan="2">Applied kVp</th><th rowspan="2">${per}</th><th colspan="${n}">Radiation Output (${unit})</th><th rowspan="2">Average Output (${unit})</th>
        <th rowspan="2">${unit}/${per}</th><th rowspan="2">Coefficient of Variation (CoV)</th><th rowspan="2">Remarks</th></tr><tr>${range(n).map((k) => `<th>${k + 1}</th>`).join('')}</tr>
        ${rows.map(({ x, r }, i) => `<tr><td class="c">${val(x.kvp)}</td><td class="c">${val(x.mas || o.mas)}</td>${range(n).map((k) => `<td class="c">${val(x.r[k])}</td>`).join('')}
          <td class="c">${val(c['m' + r])}</td><td class="c">${perUnit(c['m' + r], x.mas || o.mas)}</td><td class="c">${val(c['v' + r])}</td>${i === 0 ? `<td rowspan="${rows.length}" class="c b">${verdict(R)}</td>` : ''}</tr>`).join('')}
        <tr><td colspan="${n + 6}" class="c b">CoV = X⁻ˡ [Ʃ (Xi -X )² /n-1]½<br><br>Tolerence : ${esc(t.tolerance)}</td></tr></table>`;
  },

  leakage: (d, c, R, t, f, o, ctx) => {
    const current = o.currentUnit === 'mAs' ? 'mAs' : 'mA';
    const side = (k) => `<td class="c">${val(d.tube[k])}</td>`;
    const line = (name, max, leak) => working('Maximum leakage', `${esc(d.workload || '')} mA-min in 1 hr X&nbsp;&nbsp; ${val(max)}&nbsp;&nbsp; Max Radiation level (mR/hr)`,
      `60 X&nbsp;&nbsp; ${esc(d.ma || '')}&nbsp;&nbsp; ${current} used for measurement`);
    return ops([['FFD (cm)', d.ffd], ['kVp', d.kvp], [current, d.ma], ['Time', d.time ? d.time + ' sec' : '']]) +
      `<table class="fp"><tr><th rowspan="2">Location<br>( at ${o.at5cm ? '5 cm from the housing' : '1.0 m from the focus'})</th><th colspan="5">Radiation Level (mR/hr)</th><th rowspan="2">Result</th></tr>
        <tr><th>Left</th><th>Right</th><th>Front</th><th>Back</th><th>Top</th></tr>
        <tr><td class="c b">Tube Housing</td>${range(5).map(side).join('')}<td class="c b"${o.collimator ? ' rowspan="2"' : ''}>${verdict(R)}</td></tr>
        ${o.collimator ? `<tr><td class="c b">Collimator</td>${range(5).map((k) => `<td class="c">${val(d.coll[k])}</td>`).join('')}</tr>` : ''}
        <tr><td colspan="7" class="b">Tolerence: ${leakTolerance(t, o, ctx.mod)}</td></tr></table>
      <p>Work Load = ${esc(d.workload || '')} mA-min in one hr</p>
      ${line('Tube Housing', c.mt)}${o.collimator ? line('Collimator', c.mc) : ''}
      <table class="kv res"><tr><td>Maximum radiation leakage from Tube Housing</td><td>=</td><td class="b">${val(c.lt)}</td><td>mR in one hour</td></tr>
        ${o.collimator ? `<tr><td>Maximum radiation leakage from Tube Collimator</td><td>=</td><td class="b">${val(c.lc)}</td><td>mR in one hour</td></tr>` : ''}</table>`;
  },

  lowc: (d, c, R, t) => ops([['kVp', d.kvp]]) +
    `<table class="fp"><tr><td>Diameter of the smallest size hole clearly resolved on the monitor</td><td class="c w22 b">${d.val ? esc(d.val) + ' mm' : '—'}</td><td class="c b w9" rowspan="2">${verdict(R)}</td></tr>
      <tr><td>Recommended performance standard</td><td class="c">${esc(t.tolerance)}</td></tr></table>`,

  highc: (d, c, R, t) => ops([['kVp', d.kvp]]) +
    `<table class="fp"><tr><td>Bar strips resolved on the monitor</td><td class="c w22 b">${d.val ? esc(d.val) + ' lp/mm' : '—'}</td><td class="c b w9" rowspan="2">${verdict(R)}</td></tr>
      <tr><td>Recommended performance standard</td><td class="c">${esc(t.tolerance)}</td></tr></table>`,

  tabletop: (d, c, R, t) =>
    `<table class="fp"><tr><th>Distance from Focus to Table top (cm)</th><th>Applied kVp</th><th>Applied mA</th><th>Exposure rate at table top (cGy/Min)</th><th>Remarks</th></tr>
      <tr><td class="c">${d.dist ? esc(d.dist) + ' cm' : '—'}</td><td class="c">${val(d.kvp)}</td><td class="c">${val(d.ma)}</td><td class="c">${d.rate ? esc(d.rate) + ' cGy/Min' : '—'}</td>
        <td class="c">${esc((d.aec || 'Without AEC') + ' Mode')}<br><b>${verdict(R)}</b></td></tr>
      <tr><td colspan="5" class="b">Tolerence:<br>${t.tolerance.split(' · ').map((x, i) => `${i + 1}. ${esc(x)}`).join('<br>')}</td></tr></table>`,

  /** Total filtration of a mammography unit, as its sheet: the target line, the HVL table, the result and the recommended values. */
  hvlm: (d, c, R, t, f, o, ctx) => {
    const hvl = d.hvl ? esc(d.hvl) + ' mm of Al' : '—';
    const meter = ctx.d.instruments && ctx.d.instruments[0] && ctx.d.instruments[0].name;
    return `<p>Molybdenum Target, Beryllium window or Rh/Rh Rh (or) W/Al Rh${d.target ? ` &nbsp;&nbsp; (Target / Filter: ${esc(d.target)})` : ''}</p>
      <table class="fp hvl"><tr><th>Operating Potential</th><th>mAs</th><th>Result</th></tr>
        <tr><td class="c">${val(d.kvp)}</td><td class="c">${val(d.mas)}</td><td class="c">${hvl}</td></tr></table>
      <table class="kv res"><tr><td>Result: The HVL of the unit is</td><td>=</td><td>${hvl}</td><td>${verdict(R)}</td></tr>
        ${d.comp ? `<tr><td>Aluminium equivalence of the compression device</td><td>=</td><td>${esc(d.comp)} mm of Al</td><td></td></tr>` : ''}
        <tr><td>Recommended Value:</td><td></td><td colspan="2">${HVL_LINES.map(esc).join('<br>')}</td></tr></table>
      ${meter ? `<p class="meter">We have measured directly from ${esc(meter)}</p>` : ''}`;
  },

  phantom: (d, c, R, t) => `<p class="b">IMAGING PERFORMANCE EVALUATION:</p>
    <p>Equipment Used: Mammographic Imaging Phantom${d.kvp ? ` &nbsp;&nbsp; kVp: ${esc(d.kvp)}` : ''}${d.mas ? ` &nbsp;&nbsp; mAs: ${esc(d.mas)}` : ''}</p>
    <table class="fp"><tr><th class="w9">Sr.No</th><th>Name of the object in Mammography phantom</th><th>Number of object visible in the film exposed with Mammography Phantom</th><th>Tolerance</th><th class="w9">Remarks</th></tr>
      ${[['Fibers', d.fib, 4], ['Micro Calcification', d.cal, 3], ['Masses', d.mass, 3]].map(([n, v, min], i) => `<tr><td class="c">${i + 1}</td><td>${n}</td><td class="c">${val(v)}</td>
        <td>At least ${min} ${n.toLowerCase()} must be clearly visible</td>${i === 0 ? `<td rowspan="3" class="c b">${verdict(R)}</td>` : ''}</tr>`).join('')}</table>`,

  ctdi: (d, c, R, t) => ops([['kVp', d.kvp], ['mA', d.ma]]) +
    `<table class="fp"><tr><th>Stated CTDIw (mGy)</th><th>Measured CTDIw (mGy)</th><th>Deviation</th><th>Tolerence</th><th>Remarks</th></tr>
      <tr><td class="c">${val(d.stated)}</td><td class="c">${val(d.measured)}</td><td class="c">${val(c.dev)}</td><td class="c b">${esc(t.tolerance)}</td><td class="c b">${verdict(R)}</td></tr></table>`
};

function pages(rep, mod, issued) {
  const S = rep.settings;
  const d = rep.details;
  const ev = rep.evaluation;
  const ulr = issued ? rep.ulr : '(assigned on authorisation)';
  const watermark = '<div class="logo-wm"><img src="/images/logo.png" alt=""></div>' + (issued ? '' : '<div class="watermark">DRAFT</div>');
  // A sign or seal is stamped over the text, as on paper: it takes no room of its own. "after" puts it just right of the label.
  const img = (imgId, cls, at = '') => (imgId ? `<span class="stamp ${at}"><img class="${cls}" src="/api/reports/images/${imgId}" alt=""></span>` : '');
  const signatory = [S.signatoryName, S.signatoryTitle].filter(Boolean).join(', ');
  const overall = ev.overall === 'INCOMPLETE' ? 'INCOMPLETE' : ev.overall;
  const ulrBox = `<table class="ulrbox"><tr><th>ULR NO:</th><td>${esc(ulr)}</td></tr></table>`;
  const sealFoot = S.sealImageId ? `<img class="seal" src="/api/reports/images/${S.sealImageId}" alt="">` : '';
  const institution = `<div class="instn">Signature of Institution's Representative:<br>Name of Institution:<br>Seal of the Institution:</div>`;
  const authorised = (place) => `<div class="auth"><div class="pd">Place : ${esc(place || '')}<br>Date : ${dmy(d.testDate)}</div>
    <div class="who"><div class="sigline">Reviewed &amp; Authorized Signature : ${img(S.signatureImageId, 'sign', 'after')}</div>
      <table class="kv"><tr><td>Name of the Engineer</td><td>: ${esc(signatory)}</td></tr><tr><td>Designation</td><td>: ${esc(S.signatoryDesignation || '')}</td></tr>
      <tr><td>Name of Service Agency</td><td>: ${esc(S.companyName)}</td></tr><tr><td>Seal of Service Agency</td><td>: ${img(S.sealImageId, 'seal', 'after')}</td></tr></table></div></div>`;

  // BECQ's letterhead exactly as on the sample sheets.
  const letterhead = '<div class="lh"><img src="/images/report-letterhead.png" alt=""></div>';

  const types = ['Original', 'Correction', 'Amendment'];
  const reportType = types.map((t) => (t === rep.reportType ? esc(t) : `<s>${esc(t)}</s>`)).join(' /');
  const instruments = d.instruments.map((x, k) => `<tr><td class="c">${k + 1}</td><td>${esc(x.name)}</td><td class="c">${esc(x.serialNo)}</td><td class="c">${esc(x.make)}</td>
      <td class="c">${[x.calibratedOn, x.validUntil].filter(Boolean).map(dotted).join('-')}</td></tr>`).join('');

  const front = (no, of) => `<div class="page front">${watermark}${letterhead}
    <table class="fp hd"><tr><td class="w14">ULR NO</td><td class="w40">${esc(ulr)}</td><td class="w18">Request No</td><td>${esc(d.requestNo || '')}</td></tr>
      <tr><td colspan="4" class="title">QUALITY ASSURANCE TEST REPORT FOR DIAGNOSTIC X RAY EQUIPMENT</td></tr>
      <tr><td colspan="2" class="cust"><b>Customer Name &amp; Location of Testing Activities:</b><span class="v">${esc(d.customerName || '')}</span><span class="v">${esc(d.customerAddress || '')}</span></td>
        <td colspan="2" class="cust"><b>Contact Details of Customer;</b><div class="ct">${[['Name :', d.contactName], ['Phone Number:', d.contactPhone],
          ['Designation :', d.contactDesignation], ['Mail :', d.contactEmail]].map(([k, v]) => `<b>${k}</b><span>${esc(v || '')}</span>`).join('')}</div></td></tr></table>
    <table class="fp eq"><tr><td class="w14">Equipment Type</td><td class="v w40">${esc(mod.equipmentType)}</td><td class="w18">Request Date</td><td class="v">${dmy(d.requestDate)}</td></tr>
      <tr><td>Make</td><td class="v">${esc(d.make || '')}</td><td>QA Test Done Date</td><td class="v">${dmy(d.testDate)}</td></tr>
      <tr><td>Model</td><td class="v">${esc(d.model || '')}</td><td>QA Test Next Due Date</td><td class="v">${rep.nextDueDate ? dmy(rep.nextDueDate) : '—'}</td></tr>
      <tr><td>Equipment Id</td><td class="v">${esc(d.equipmentId || '')}</td><td>Report Issuance Date</td><td class="v">${dmy(rep.issuedOn)}</td></tr>
      <tr><td>Serial No</td><td class="v">${esc(d.serialNo || '')}</td><td>Temperature</td><td class="v">${d.temperature ? esc(d.temperature) + '<sup>o</sup>C' : ''}</td></tr>
      <tr><td>Max&nbsp; kVp / mAs</td><td class="v">${esc([d.maxKvp, d.maxMas].filter(Boolean).join('/'))}</td><td>Humidity</td><td class="v">${d.humidity ? esc(d.humidity) + '%' : ''}</td></tr>
      <tr><td>Report Type</td><td class="v">${reportType}</td><td>Place Of Supply</td><td class="v">${esc(d.placeOfSupply || '')}</td></tr>
      <tr><td colspan="3" class="b"><div class="wc"><span>Working Condition of Machine: <span class="v">${esc(d.workingCondition || '')}</span></span><span>QA &amp; RPS Test Conditions</span></div></td>
        <td class="v">${esc(overall)} (Refer the Report)</td></tr>
      <tr><td colspan="4"><div class="b">QA &amp; RPS Test Standards:</div><span class="std">${standard(S.testStandard)}</span></td></tr>
      <tr><td colspan="4" class="b c">Equipment used during the QA &amp; RPS Test</td></tr></table>
    <table class="fp inst"><tr><th class="w9">S.NO</th><th>EQUIPMENT</th><th class="w18">EQU.S.NO</th><th class="w14">MAKE</th><th class="w22">Calibration Status</th></tr>${instruments}</table>
    ${issued && rep.reportType === 'Amendment' ? `<table class="fp"><tr><td><b>Amendment:</b> supersedes the earlier issue of this ULR. Reason: ${esc(rep.amendReason || '')}</td></tr></table>` : ''}
    <table class="fp sg"><tr><td colspan="2">Tested ,Reported, Reviewed &amp; Authorized By</td><td class="w18 sgh">(Signature)</td><td class="w24">Seal of the Institution</td></tr>
      <tr class="nm"><td class="w17">Name</td><td class="b">${esc(signatory)}</td><td rowspan="2" class="c">${img(S.signatureImageId, 'sign')}</td><td rowspan="2" class="c">${img(S.sealImageId, 'seal')}</td></tr>
      <tr class="dg"><td>Designation</td><td class="b">${esc(S.signatoryDesignation || '')}</td></tr></table>
    <table class="fp notes"><tr><td class="b">Note</td><td class="w24 c">Scan QR for BECQ</td></tr>
      <tr><td>${(S.reportNotes || '').split('\n').filter(Boolean).map((t, i) => `<div>${i + 1}. ${esc(t)}</div>`).join('')}</td>
        <td class="c">${S.qrImageId ? `<img class="qr" src="/api/reports/images/${S.qrImageId}" alt="">` : ''}</td></tr></table>
    ${pageNo(no, of)}</div>`;

  const results = ev.tests.filter((t) => !t.survey).flatMap((t) => t.results.map((x) => ({ ...x, key: t.key })));
  const summary = (no, of) => `<div class="page">${watermark}${ulrBox}<div class="heading">B. SUMMARY OF RADIATION SAFETY PERFORMANCE TEST REPORT:</div>
    <table class="fp sum"><tr><th class="w7">Sr. No.</th><th class="w24">Parameters tested</th><th class="w14">Specified values</th><th class="w14">Measured values</th><th>Tolerance</th><th class="w9">Remarks</th></tr>
      ${results.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${esc(x.name)}</td><td class="c">${lines(x.specified)}</td><td class="c b">${lines(x.measured)}</td><td class="c b">${summaryTolerance(x.key, x.tolerance, rep.modality)}</td><td class="c b">${PRINTED[x.status] || '—'}</td></tr>`).join('')
        || '<tr><td colspan="6">This modality has no performance tests; see the radiation protection survey.</td></tr>'}</table>
    ${d.remarks ? `<table class="fp"><tr><td><b>Remarks:</b> ${esc(d.remarks)}</td></tr></table>` : ''}
    <p class="undertake">I hereby undertake that all the information provided above is correct and in accordance with the detailed Quality Assurance Report enclosed herewith.</p>
    ${authorised(d.placeOfSupply)}${institution}${pageNo(no, of)}</div>`;

  // Detailed tests, packed into pages in order, numbered as the summary's rows. The filtration joins the operating
  // potential's table when it follows it, as on the sheets.
  // The mammography sheets print the total filtration straight after the linearity, though their summary lists it later.
  const tests = mod.tests.filter((t) => t.key !== 'survey');
  const hvlm = tests.findIndex((t) => t.key === 'hvlm');
  const lin = tests.findIndex((t) => t.key === 'linearity');
  if (hvlm > lin && lin >= 0) tests.splice(lin + 1, 0, ...tests.splice(hvlm, 1));
  const blocks = [];
  let row = 0;
  tests.forEach((t, i) => {
    if (t.key === 'filtration' && tests[i - 1] && tests[i - 1].key === 'kvptime' && !rep.readings.kvptime.na) return;
    const part = (x) => ({ t: x, d: rep.readings[x.key], section: ev.tests.find((e) => e.key === x.key) || { calcs: {}, results: [] } });
    const own = part(t);
    const next = tests[i + 1];
    const joined = t.key === 'kvptime' && !own.d.na && next && next.key === 'filtration' ? part(next) : null;
    const results = [...own.section.results, ...(joined ? joined.section.results : [])];
    const heads = (TITLES[t.key] ? [TITLES[t.key]] : results.length ? results.map((r) => r.name) : [t.title]).map((name) => `<h2><span>${++row}</span>${esc(name.toUpperCase().replace(/\bMA(S?)\b/g, 'mA$1'))}</h2>`).join('');
    const render = PRINT[t.key];
    const body = own.d.na ? `<p>${esc(own.d.na)}</p>`
      : render ? render(own.d, own.section.calcs, own.section.results, t, joined && { d: joined.d, R: joined.section.results, t: joined.t }, t.options || {}, { mod: rep.modality, d })
        : BODIES[t.key](printCells(t.key, own.d, own.section.calcs), t.options) + `<div class="tolerance"><b>Tolerence:</b> ${esc(t.tolerance)}</div>`;
    const html = `<div class="detail">${heads}${body}</div>`;
    blocks.push({ html, rows: weight(html) });
  });
  const detailGroups = [];
  blocks.forEach((b) => {
    const last = detailGroups[detailGroups.length - 1];
    if (last && last.rows + b.rows <= DETAIL_PAGE_ROWS) { last.html += b.html; last.rows += b.rows; } else detailGroups.push({ ...b });
  });
  const detail = (group) => (no, of) => `<div class="page dp">${watermark}${ulrBox}${group.html}<div class="pseal">${sealFoot}</div>${pageNo(no, of)}</div>`;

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
        <tr><td>Whether Radiation Survey Meter used for<br>the survey has valid caliberation certificate :</td><td><span class="yn">${s.valid === 'No' ? 'Yes/<u>No</u>' : '<u>Yes</u>/No'}</span></td></tr>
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
