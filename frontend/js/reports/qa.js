// QA Testing: an overview card per modality, and the list of tests for each modality.
import { api, errorText } from './api.js';
import { PAGE_SIZE, pager } from '../core.js';
import { $, $$, esc, fmtDate, resultBadge, statusBadge, badge, toast, debounce, pickDialog } from './ui.js';
import { modalities } from './modalities.js';

const searches = {};

export async function renderQaTesting(view, me, modKey) {
  const mods = await modalities();
  const counts = await api('/api/reports/modality-counts');
  if (!counts.ok) { view.innerHTML = `<div class="banner">${esc(errorText(counts))}</div>`; return; }
  const byMod = Object.fromEntries(counts.data.map((c) => [c.modality, c]));
  const total = counts.data.reduce((a, c) => a + c.total, 0);
  const tab = mods.some((m) => m.key === modKey) ? modKey : 'all';

  view.innerHTML = `<div class="ph crm-ph"><div><h2>QA Testing</h2></div></div>
    <div class="tabs"><a href="#qa" class="${tab === 'all' ? 'on' : ''}">Overview <span class="n">${total}</span></a>
      ${mods.map((m) => `<a href="#qa/${m.key}" class="${m.key === tab ? 'on' : ''}">${esc(m.name)} <span class="n">${byMod[m.key]?.total ?? 0}</span></a>`).join('')}</div>
    <div id="qaBody"></div>`;
  const body = $('#qaBody', view);

  if (tab === 'all') {
    body.innerHTML = `<div class="grid3">${mods.map((m) => overviewCard(m, byMod[m.key])).join('')}</div>`;
  } else {
    listModality(body, mods.find((m) => m.key === tab));
  }
  $$('[data-new]', view).forEach((b) => { b.onclick = () => newTest(b, b.dataset.new); });
}

function overviewCard(m, c = { total: 0, inProgress: 0 }) {
  const hasSurvey = m.tests.some((t) => t.key === 'survey');
  return `<div class="card mod-card"><div class="bd">
      <div class="mod-head"><div><b>${esc(m.name)}</b><div class="xs muted">${m.tests.length} section${m.tests.length > 1 ? 's' : ''} · ${hasSurvey ? 'Survey' : 'No survey page'}</div></div>
        <span class="badge b-mut">${c.total} tests</span></div>
      <div class="xs muted mod-tests">${esc(m.tests.map(shortName).join(' · '))}</div>
      <div class="mod-actions"><a class="btn sm" href="#qa/${m.key}">View tests${c.inProgress ? ` (${c.inProgress} draft)` : ''}</a>
        <button class="btn sm pri" data-new="${m.key}">+ New test</button></div></div></div>`;
}

/** Card text: the HTML's short test names (e.g. "kVp & time", "mA Stations", "Protection Survey"). */
function shortName(t) {
  if (t.key === 'kvptime') return 'kVp & time';
  return t.title.replace(/^(Accuracy of |Radiation |Consistency of |Performance of |Effective |Linearity of )/, '');
}

function listModality(body, m) {
  body.innerHTML = `<div class="toolbar"><input type="search" placeholder="Search ${esc(m.name)} tests…" value="${esc(searches[m.key] || '')}" data-search maxlength="100">
      <span class="xs muted" data-total></span><span class="sp"></span><button class="btn pri" data-new="${m.key}">+ New ${esc(m.name)} test</button></div><div data-table></div>`;
  let items = [];
  let page = 1;
  // One page of ten, as in the other modules' lists.
  const draw = () => {
    page = Math.min(Math.max(1, page), Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
    $('[data-table]', body).innerHTML = table(m, items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) +
      pager({ total: items.length, pageSize: PAGE_SIZE, page });
    $$('tr[data-id]', body).forEach((tr) => {
      tr.onclick = () => { location.hash = ['ISSUED', 'SUPERSEDED'].includes(tr.dataset.status) ? `#report/${tr.dataset.id}/print` : `#report/${tr.dataset.id}`; };
    });
    $$('[data-table] [data-new]', body).forEach((b) => { b.onclick = () => newTest(b, m.key); });
    $$('[data-go]', body).forEach((b) => { b.onclick = () => { page = Number(b.dataset.go); draw(); }; });
  };
  const load = async () => {
    const q = new URLSearchParams({ tab: 'ALL', modality: m.key, size: '100' });
    if (searches[m.key]) q.set('search', searches[m.key]);
    const r = await api('/api/reports?' + q);
    if (!r.ok) { $('[data-table]', body).innerHTML = `<div class="banner">${esc(errorText(r))}</div>`; return; }
    $('[data-total]', body).textContent = `${r.data.items.length} of ${r.data.total}`;
    items = r.data.items;
    page = 1;
    draw();
  };
  const reload = debounce(load, 250);
  $('[data-search]', body).oninput = (e) => { searches[m.key] = e.target.value.trim(); reload(); };
  load();
}

function table(m, items) {
  if (!items.length) {
    return `<div class="tw"><div class="empty"><b>No ${esc(m.name)} tests yet</b><p>Start a test to enter readings. Results are calculated as you type.</p>
      <button class="btn pri empty-btn" data-new="${m.key}">+ New ${esc(m.name)} test</button></div></div>`;
  }
  const rows = items.map((x) => {
    const equipment = [[x.make, x.model].filter(Boolean).join(' '), x.serialNo].filter(Boolean).join(' · ');
    return `<tr class="click" data-id="${x.id}" data-status="${x.status}">
      <td><span class="mono b">${esc(x.qaNo)}</span><div class="xs muted">${fmtDate(x.testDate || x.updatedAt)}</div></td>
      <td><b>${esc(x.customerName || 'Client not selected')}</b><div class="xs muted">${esc(equipment || '—')}</div></td>
      <td>${esc(x.engineerName || '—')}</td><td>${resultBadge(x.overall)}</td>
      <td>${statusBadge(x.status)}${x.amendment ? ' ' + badge('info', 'Amendment') : ''}${x.retest ? ' ' + badge('info', 'Retest') : ''}</td></tr>`;
  }).join('');
  return `<div class="tw"><table class="dt"><thead><tr><th>Test</th><th>Client &amp; equipment</th><th>Engineer</th><th>Result</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** A test is started from a machine on a booked visit; every tester shares that queue, whoever the visit is assigned to. */
async function newTest(button, key) {
  button.disabled = true;
  const r = await api('/api/reports/my-visits?modality=' + encodeURIComponent(key));
  button.disabled = false;
  if (!r.ok) { toast(errorText(r), false); return; }
  const label = (v) => `<b>${esc(v.clientName)}</b>${v.clientCity ? ' · ' + esc(v.clientCity) : ''}
    <div class="xs muted">${esc([[v.make, v.model].filter(Boolean).join(' '), v.serialNo, v.room].filter(Boolean).join(' · '))}</div>
    <div class="xs muted">${esc([v.requestNo, fmtDate(v.visitDate), v.engineerName].filter(Boolean).join(' · '))}</div>${v.reportId ? badge('info', v.qaNo + ' open') : ''}`;
  const visit = await pickDialog('Choose the machine to test', r.data, label, 'No visit is booked for this test type.');
  if (visit) location.hash = visit.reportId ? '#report/' + visit.reportId : '#qa-reports/new?equipment=' + visit.equipmentId;
}
