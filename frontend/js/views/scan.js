/*
 * What a machine's QR code opens, after sign in: that machine's two latest issued QA reports and nothing else.
 * Made for a phone. Read only: no edit, print or download here; the app's menus are hidden while it is open (app.js).
 *
 * The reports come from GET /api/reports/machine/{id}, which returns only reports tied to this machine (qa_report.
 * equipment_id) that are issued and current, so a report of another machine can never show here.
 */
import '../../css/reports.css';
import '../../css/machine-reports.css';
import { MODALITIES, daysBetween, esc, fmtDate, get, plural, today } from '../core.js';
import { joined } from '../domain.js';
import { issuedReportPages } from '../reports/document.js';
import { modality as reportModality } from '../reports/modalities.js';

const PAPER = 794; // an A4 page at 96 dpi: the printed report is scaled down to the phone's width

const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>';
const DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>';

const WORD = { PASS: 'Pass', FAIL: 'Fail', INCOMPLETE: 'Incomplete' };
const STATUS = { PASS: 'Pass', FAIL: 'Fail', NA: 'N/A', PENDING: 'Not entered' };

/** Pass / fail / not applicable counts of a report's summary rows. */
function tally(rep) {
  const rows = rep.evaluation.tests.flatMap((t) => t.results.map((r) => ({ ...r, section: t.title, survey: t.survey })));
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  return { rows, pass, fail, counted: pass + fail };
}

/** "Due in 3 months", "Overdue by 12 days" … from the report's next due date. */
function dueText(date) {
  if (!date) return { text: 'Not set', tone: '' };
  const days = daysBetween(today(), date);
  if (days < 0) return { text: `Overdue by ${plural(-days, 'day')}`, tone: 'bad' };
  if (days === 0) return { text: 'Due today', tone: 'warn' };
  if (days <= 60) return { text: `Due in ${plural(days, 'day')}`, tone: 'warn' };
  return { text: `Due in ${plural(Math.round(days / 30.4), 'month')}`, tone: 'ok' };
}

function ring(t, overall) {
  const share = t.counted ? t.pass / t.counted : 0;
  const c = 2 * Math.PI * 52;
  return `<svg class="mr-ring" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="52" class="mr-ring-track"/>
    <circle cx="60" cy="60" r="52" class="mr-ring-fill ${overall}" stroke-dasharray="${(share * c).toFixed(1)} ${c.toFixed(1)}"/></svg>`;
}

function verdict(rep, t) {
  const overall = rep.evaluation.overall;
  const line = overall === 'PASS' ? `All ${plural(t.counted, 'parameter')} within tolerance`
    : overall === 'FAIL' ? `${t.fail} of ${plural(t.counted, 'parameter')} outside tolerance` : 'Some readings were not entered';
  return `<div class="mr-verdict ${overall}">
    <div class="mr-ring-box">${ring(t, overall)}<div class="mr-ring-num"><b>${t.pass}</b><span>of ${t.counted}</span></div></div>
    <div class="mr-verdict-text"><span class="mr-kicker">QA &amp; RPS test result</span><b class="mr-word">${WORD[overall] || esc(overall)}</b><span>${esc(line)}</span></div>
  </div>`;
}

function facts(rep, latest) {
  const d = rep.details;
  // How far off the next QA is matters only for the latest report; an older one was followed by a newer test.
  const due = latest ? dueText(rep.nextDueDate) : { text: '', tone: '' };
  const item = (label, value, cls = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<dl class="mr-facts">
    ${item('ULR no.', `<span class="mr-mono">${esc(rep.ulr)}</span>`, 'wide')}
    ${item('QA test date', esc(fmtDate(d.testDate)))}
    ${item('Next QA due', `${esc(fmtDate(rep.nextDueDate))}${due.text ? `<small class="${due.tone}">${esc(due.text)}</small>` : ''}`)}
    ${item('Issued on', esc(fmtDate(rep.issuedOn)))}
    ${item('Report', esc(rep.reportType === 'Original' ? 'Original' : `${rep.reportType} · v${rep.version}`))}
    ${item('Tested by', esc(d.engineerName || '–'))}
    ${item('Authorised by', esc(rep.authorisedByName || '–'))}
  </dl>`;
}

function results(t) {
  return `<ol class="mr-tests">${t.rows.map((r) => `<li class="${r.status}">
      <span class="mr-dot" aria-hidden="true"></span>
      <div><b>${esc(r.name)}</b><small>${esc(joined([r.measured, r.tolerance && `Tolerance ${r.tolerance}`], ' · '))}</small></div>
      <em>${STATUS[r.status] || esc(r.status)}</em></li>`).join('')}</ol>`;
}

function report(rep, mod, index) {
  const t = tally(rep);
  return `<section class="mr-report" id="mr-r${index}" role="tabpanel" aria-labelledby="mr-t${index}"${index ? ' hidden' : ''}>
    ${verdict(rep, t)}
    ${facts(rep, index === 0)}
    <h3 class="mr-h">Test results <span>${plural(t.rows.length, 'parameter')}</span></h3>
    ${results(t)}
    <h3 class="mr-h">${DOC}Official report <span>pinch to zoom</span></h3>
    <div class="mr-paper qa-mod"><div class="mr-fit">${issuedReportPages(rep, mod)}</div></div>
  </section>`;
}

function tabs(reports) {
  if (reports.length < 2) return '';
  return `<div class="mr-tabs" role="tablist" aria-label="Reports">${reports.map((r, i) => `<button type="button" role="tab" id="mr-t${i}"
      aria-controls="mr-r${i}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}" class="${r.evaluation.overall}">
      <span>${i ? 'Previous' : 'Latest'}</span><b>${esc(fmtDate(r.details.testDate))}</b><i>${WORD[r.evaluation.overall] || ''}</i></button>`).join('')}
    <span class="mr-tab-ink" aria-hidden="true"></span></div>`;
}

function hero(m, count) {
  return `<header class="mr-hero">
    <img class="mr-mark" src="/images/logo-mark.svg" alt="" aria-hidden="true">
    <div class="mr-top"><span class="mr-chip">${SHIELD}BECQ QA report</span><span class="mr-chip ghost">${LOCK}View only</span></div>
    <h1>${esc(MODALITIES[m.modality] || m.modality)}</h1>
    <p class="mr-serial">${esc(joined([joined([m.make, m.model], ' '), `S/N ${m.serialNo}`], ' · '))}</p>
    <p class="mr-site">${esc(joined([m.clientName, m.clientCity, m.room && `Room ${m.room}`], ' · '))}</p>
    <p class="mr-count">${count ? `${count === 1 ? 'Latest issued report' : 'Two latest issued reports'}` : 'No issued report yet'}</p>
  </header>`;
}

const message = (title, text) => `<div class="mr-empty">${DOC}<b>${esc(title)}</b><span>${esc(text)}</span></div>`;

/** Fits the A4 pages to the width they have. */
function fit(root) {
  root.querySelectorAll('.mr-paper').forEach((paper) => {
    const width = paper.clientWidth;
    if (!width) return;
    paper.querySelector('.mr-fit').style.setProperty('zoom', String(Math.min(1, width / PAPER)));
  });
}

function wireTabs(root) {
  const buttons = [...root.querySelectorAll('.mr-tabs [role=tab]')];
  const show = (i, focus) => {
    buttons.forEach((b, n) => { b.setAttribute('aria-selected', String(n === i)); b.tabIndex = n === i ? 0 : -1; });
    root.querySelectorAll('.mr-report').forEach((p, n) => { p.hidden = n !== i; });
    root.querySelector('.mr-tabs')?.style.setProperty('--at', String(i));
    if (focus) buttons[i].focus();
    fit(root);
    root.querySelector('.mr-tabs')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => show(i, false));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      show((i + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length, true);
    });
  });
}

export async function machineReportsPage(box, id) {
  box.innerHTML = '<div class="mr mr-loading"><div class="mr-hero"><span class="mr-shimmer"></span><span class="mr-shimmer short"></span></div></div>';
  let data;
  try {
    data = await get(`/api/reports/machine/${encodeURIComponent(id)}`);
  } catch (error) {
    box.innerHTML = `<div class="mr">${message(error.status === 404 ? 'Machine not found' : 'Could not load the reports',
      error.status === 404 ? 'This QR code does not match a machine in the register.' : error.message)}</div>`;
    return;
  }
  const mods = await Promise.all(data.reports.map((r) => reportModality(r.modality)));
  box.innerHTML = `<div class="mr">${hero(data.machine, data.reports.length)}
    ${data.reports.length ? tabs(data.reports) + data.reports.map((r, i) => report(r, mods[i], i)).join('')
      : message('No QA report yet', 'Reports appear here once a QA test of this machine is authorised and issued.')}
    <p class="mr-foot">${LOCK}Issued reports are locked. They cannot be changed or downloaded here.</p></div>`;
  const root = box.querySelector('.mr');
  wireTabs(root);
  fit(root);
  const refit = () => { if (root.isConnected) fit(root); else removeEventListener('resize', refit); };
  addEventListener('resize', refit);
}
