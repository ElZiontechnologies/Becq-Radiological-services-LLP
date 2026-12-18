// Reports: lists by stage. Report settings live in Settings → Report settings & ULR.
import { api, errorText } from './api.js';
import { $, $$, esc, fmtDate, resultBadge, statusBadge, badge, debounce } from './ui.js';
import { PAGE_SIZE, pager } from '../core.js';
import { modalities } from './modalities.js';

const TABS = [['review', 'REVIEW', 'Pending review'], ['issued', 'ISSUED', 'Issued reports'], ['drafts', 'DRAFTS', 'Drafts'],
  ['returned', 'RETURNED', 'Returned'], ['closed', 'CLOSED', 'Superseded / Withdrawn']];
/** Tabs for those who only read issued reports. */
const READER_TABS = ['issued', 'closed'];
const PRINTED = ['ISSUED', 'SUPERSEDED'];
const TESTER_ROLES = ['ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER', 'REPORT_STAFF'];
const filters = { search: '', modality: '' };

export async function renderReports(view, me, tabName) {
  const tester = TESTER_ROLES.includes(me.role);
  const admin = me.role === 'ADMIN';
  // Old links to the settings tab go to where report settings now live.
  if (tabName === 'settings') { location.hash = admin ? '#settings/report' : '#reports'; return; }
  const tab = TABS.find((t) => t[0] === tabName) && (tester || READER_TABS.includes(tabName)) ? tabName : tester ? 'review' : 'issued';
  const mods = await modalities();
  MODALITY_NAMES = Object.fromEntries(mods.map((m) => [m.key, m.name]));

  view.innerHTML = `<div class="ph crm-ph"><div><h2>Reports</h2></div></div>
    <div class="tabs">${TABS.filter((t) => tester || READER_TABS.includes(t[0])).map(([k, , l]) => `<a href="#reports/${k}" class="${k === tab ? 'on' : ''}" data-tab="${k}">${esc(l)} <span class="n" data-count="${k}"></span></a>`).join('')}
</div>
    <div id="tabBody"></div>`;

  const body = $('#tabBody', view);

  body.innerHTML = `<div class="toolbar"><input type="search" placeholder="Search ULR, QA no., customer or serial no." value="${esc(filters.search)}" data-search maxlength="100">
      <select data-modality><option value="">All modalities</option>${mods.map((m) => `<option value="${m.key}"${m.key === filters.modality ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
      <span class="xs muted" data-total></span></div><div data-table></div>`;

  let items = [];
  let page = 1;
  // One page of ten, as in the other modules' lists.
  const draw = () => {
    page = Math.min(Math.max(1, page), Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
    $('[data-table]', body).innerHTML = table(tab, items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), tester) +
      pager({ total: items.length, pageSize: PAGE_SIZE, page });
    $$('tr[data-id]', body).forEach((tr) => { tr.onclick = () => { location.hash = PRINTED.includes(tr.dataset.status) ? `#report/${tr.dataset.id}/print` : `#report/${tr.dataset.id}`; }; });
    $$('[data-go]', body).forEach((b) => { b.onclick = () => { page = Number(b.dataset.go); draw(); }; });
  };
  const load = async () => {
    const q = new URLSearchParams({ tab: TABS.find((t) => t[0] === tab)[1], size: '100' });
    if (filters.search) q.set('search', filters.search);
    if (filters.modality) q.set('modality', filters.modality);
    const r = await api('/api/reports?' + q);
    if (!r.ok) { $('[data-table]', body).innerHTML = `<div class="banner">${esc(errorText(r))}</div>`; return; }
    TABS.forEach(([k, key]) => { const n = $(`[data-count="${k}"]`, view); if (n) n.textContent = r.data.counts[key] ?? ''; });
    $('[data-total]', body).textContent = `${r.data.items.length} of ${r.data.total}`;
    items = r.data.items;
    page = 1;
    draw();
  };
  const reload = debounce(load, 250);
  $('[data-search]', body).oninput = (e) => { filters.search = e.target.value.trim(); reload(); };
  $('[data-modality]', body).onchange = (e) => { filters.modality = e.target.value; load(); };
  load();
}

function table(tab, items, tester) {
  if (!items.length) {
    const text = { review: ['Nothing waiting for review', 'QA tests submitted by engineers appear here for review, sign-off and ULR assignment.'],
      issued: ['No reports issued yet', 'Reports appear here once a submitted QA test is authorised and given a ULR.'],
      drafts: ['No drafts', 'QA tests being entered are listed here.'],
      returned: ['Nothing returned', ''],
      closed: ['Nothing superseded or withdrawn', ''] }[tab];
    return `<div class="tw"><div class="empty"><b>${esc(text[0])}</b><p>${esc(text[1])}${tester && tab === 'drafts' ? ' Start one from QA Testing.' : ''}</p></div></div>`;
  }
  const head = tab === 'issued'
    ? '<th>ULR</th><th>Customer &amp; equipment</th><th>Type</th><th>Result</th><th>Status</th><th>eLORA</th>'
    : '<th>QA test</th><th>Modality</th><th>Customer &amp; serial no.</th><th>Engineer</th><th>Result</th><th>Status</th>';
  const rows = items.map((x) => tab === 'issued'
    ? `<tr class="click" data-id="${x.id}" data-status="${x.status}"><td><span class="mono b">${esc(x.ulr)}</span><div class="xs muted">Issued ${fmtDate(x.issuedOn)}</div></td>
        <td><b>${esc(x.customerName || '—')}</b><div class="xs muted">${esc(modalityName(x.modality))}${x.serialNo ? ' · ' + esc(x.serialNo) : ''}</div></td>
        <td>${badge(x.amendment ? 'info' : 'mut', x.amendment ? 'Amendment v' + x.version : 'Original')}${x.retest ? ' ' + badge('info', 'Retest') : ''}</td><td>${resultBadge(x.overall)}</td>
        <td>${statusBadge(x.status)}</td><td>${x.eloraUploadedOn ? badge('ok', 'Uploaded ' + fmtDate(x.eloraUploadedOn)) : badge('warn', 'Pending')}</td></tr>`
    : `<tr class="click" data-id="${x.id}" data-status="${x.status}"><td><span class="mono b">${esc(x.qaNo)}</span><div class="xs muted">${x.ulr ? esc(x.ulr) + ' · ' : ''}${fmtDate(x.testDate)}</div></td>
        <td>${esc(modalityName(x.modality))}</td><td><b>${esc(x.customerName || 'Customer not entered')}</b><div class="xs muted">${esc(x.serialNo || '')}</div></td>
        <td>${esc(x.engineerName || x.createdByName)}</td><td>${resultBadge(x.overall)}</td><td>${statusBadge(x.status)}${x.reviewed ? ' ' + badge('ok', 'Reviewed') : ''}${x.amendment ? ' ' + badge('info', 'Amendment') : ''}${x.retest ? ' ' + badge('info', 'Retest') : ''}</td></tr>`).join('');
  return `<div class="tw"><table class="dt"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

let MODALITY_NAMES = {};
const modalityName = (key) => MODALITY_NAMES[key] || key;

