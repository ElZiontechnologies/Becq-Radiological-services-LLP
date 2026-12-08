import '../../css/dashboard.css';
import { $, MODALITIES, REQUEST_STATUS, can, esc, get, icon, options, plural, query, skeleton, today } from '../core.js';
import { joined } from '../domain.js';
import { clientPicker, load } from './shared.js';
import { rangeFor, validDay } from './dashboard-charts.js';
import { enhance, interactive } from './dashboard-fx.js';
import { requestQueue } from './dashboard-queue.js';
import { niceSelect } from './dash-select.js';
import {
  DUE, EMPTY, OUTSTANDING, QA_BUCKETS, SCHEDULE, attention, complianceTracker, equipment, financeChart,
  financeTotals, financeWidgets, linkTo, panel, qaFollowup, rowList, schedule, summaryCard,
  upcoming, workload, workQueue
} from './dashboard-widgets.js';

const PROFILES = {
  ADMIN: { key: 'admin', label: 'Administrator', description: 'Monitor QA, service delivery and accounts in one place.' },
  TECHNICAL_MANAGER: { key: 'technical', label: 'Technical Manager', description: 'Track QA follow-up, visits and engineer assignments.' },
  ENGINEER: { key: 'engineer', label: 'QA Engineer', description: 'See your assigned visits and the QA work that needs attention.' },
  QUALITY_MANAGER: { key: 'quality', label: 'Quality Manager', description: 'Monitor recorded registrations and upcoming quality deadlines.' },
  ACCOUNTS: { key: 'accounts', label: 'Accounts', description: 'Track invoices, collections, payment deadlines and outstanding balances.' },
  VIEWER: { key: 'viewer', label: 'Viewer', description: 'Review equipment validity and service activity.' }
};
const PRESETS = {
  today: 'Today', week: 'This week', month: 'This month', quarter: 'Last 3 months', half: 'Last 6 months', year: 'This year', custom: 'Custom date range'
};
const FALLBACK = { key: 'unknown', label: '', description: 'Dashboard data is unavailable for this account.' };
const OVERDUE = DUE + '?tab=OVERDUE';

export function dashboardPage(box, user) {
  const profile = Object.hasOwn(PROFILES, user?.role) ? PROFILES[user.role] : FALLBACK;
  const role = profile.key;
  const preset = role === 'engineer' ? 'week' : 'half';
  const scope = { ...rangeFor(preset, today()), clientId: '', modality: '' };
  // Admin's panels are all 'now' views and ignore the period, client and modality filters, so Admin gets no filter bar.
  const hasPeriod = ['technical', 'engineer', 'accounts', 'viewer'].includes(role);
  const canFilterWork = ['admin', 'technical', 'viewer'].includes(role);
  box.innerHTML = `<div class="dash">
    ${header(user, profile, canFilterWork, hasPeriod, preset, scope)}
    <div data-dashboard-current aria-busy="true"></div>
    <dialog class="dash-detail" aria-labelledby="dash-detail-title">
      <header><h3 id="dash-detail-title"></h3><form method="dialog"><button class="btn sm" aria-label="Close details">${icon('close')}</button></form></header>
      <div data-detail-body></div>
    </dialog>
  </div>`;
  const root = $('.dash', box);
  const host = $('[data-dashboard-current]', root);
  const filters = $('form.dash-filters', root);
  const detail = $('.dash-detail', root);
  let data;
  let period;
  let periodError;
  let loadedScope;
  let revision = 0;
  let detailRevision = 0;
  let drawn = false;
  let queue;
  interactive(root);

  const draw = () => {
    if (!data || !box.isConnected) return;
    host.classList.remove('enter');
    host.innerHTML = drawDashboard(data, period, loadedScope, role, periodError);
    enhance(host, { first: !drawn });
    drawn = true;
    // The four BECQ cards sit beside the greeting, in the top row.
    const top = $('[data-dash-top]', root);
    $('.dash-becq', top)?.remove();
    const becq = $('.dash-becq', host);
    if (becq) top.append(becq);
    top.classList.toggle('with-kpis', Boolean(becq));
    const slot = $('[data-request-queue]', host);
    if (slot) {
      queue ??= requestQueue();
      slot.replaceWith(queue.el);
      queue.refresh();
    }
  };
  const updatePeriod = async () => {
    const mine = ++revision;
    const requested = { ...scope };
    filters.setAttribute('aria-busy', 'true');
    const status = $('[data-filter-status]', filters);
    status.textContent = 'Updating period…';
    try {
      const result = await get('/api/dashboard/period' + query(requested));
      if (mine !== revision || !box.isConnected) return;
      period = result;
      loadedScope = requested;
      periodError = '';
      status.textContent = '';
    } catch (error) {
      if (mine !== revision || !box.isConnected) return;
      periodError = error.message;
      status.textContent = 'Could not update the analytics.';
    } finally {
      if (mine === revision && box.isConnected) {
        filters.removeAttribute('aria-busy');
        draw();
      }
    }
  };

  if (filters) {
    filters.querySelectorAll('select').forEach(niceSelect);
    const presetInput = $('[name="range"]', filters);
    const custom = $('[data-custom]', filters);
    const from = $('[name="from"]', filters);
    const to = $('[name="to"]', filters);
    const error = $('[data-date-error]', filters);
    const choose = () => {
      error.textContent = '';
      if (presetInput.value !== 'custom') {
        Object.assign(scope, rangeFor(presetInput.value, data?.today || today()));
        from.value = scope.from;
        to.value = scope.to;
      } else {
        if (!validDay(from.value) || !validDay(to.value) || from.value > to.value) {
          error.textContent = 'Enter a valid start and end date in order, from 1950 to 2100.';
          return;
        }
        Object.assign(scope, { from: from.value, to: to.value });
      }
      updatePeriod();
    };
    presetInput.addEventListener('change', () => {
      custom.hidden = presetInput.value !== 'custom';
      choose();
    });
    filters.addEventListener('submit', (event) => { event.preventDefault(); choose(); });
    const modality = $('[name="modality"]', filters);
    if (modality) modality.addEventListener('change', () => {
      scope.modality = modality.value;
      updatePeriod();
    });
    const picker = $('[data-dashboard-client]', filters);
    if (picker) {
      const clear = $('[data-client-clear]', filters);
      clientPicker(picker, { onPick(client) {
        const id = client?.id || '';
        if (id === scope.clientId) return;
        scope.clientId = id;
        clear.hidden = !id;
        updatePeriod();
      } });
      const input = $('input', picker);
      input.setAttribute('aria-label', 'Filter QA and service requests by client');
      input.placeholder = 'Search clients';
      clear.addEventListener('click', () => {
        input.value = '';
        input.dispatchEvent(new Event('input'));
        input.focus();
      });
    }
    updatePeriod();
  }

  const updateHint = (target) => {
    const hint = target.closest('[data-hint]');
    const tooltip = hint?.closest('.dash-panel')?.querySelector('[data-tooltip]');
    if (tooltip) tooltip.textContent = hint.dataset.hint;
  };
  root.addEventListener('pointerover', (event) => updateHint(event.target));
  root.addEventListener('focusin', (event) => updateHint(event.target));
  root.addEventListener('click', (event) => {
    updateHint(event.target);
    const jump = event.target.closest('a[href^="#dashboard/"]');
    if (jump) {
      event.preventDefault();
      const section = $('[data-focus-section="' + CSS.escape(jump.hash.split('/')[1]) + '"]', root);
      section?.focus();
    }
    const trigger = event.target.closest('[data-detail]');
    if (trigger) {
      const [kind, status] = trigger.dataset.detail.split(':');
      openDetail(kind, status);
    }
    if (event.target.closest('[data-period-retry]')) updatePeriod();
  });
  detail.addEventListener('close', () => { ++detailRevision; });
  function openDetail(kind, status) {
    const request = kind === 'requests';
    const label = request ? REQUEST_STATUS[status] : QA_BUCKETS[status]?.[0];
    if (!label) return;
    const drillScope = loadedScope;
    const pane = $('[data-detail-body]', detail);
    $('#dash-detail-title', detail).textContent = request ? `${label} service requests` : `${label} equipment`;
    if (!detail.open) detail.showModal();
    const render = async (page) => {
      const mine = ++detailRevision;
      pane.innerHTML = skeleton(3);
      try {
        const result = await get(`/api/dashboard/${kind}` + query({ ...(request ? drillScope : {}), status, page }));
        if (mine !== detailRevision || !box.isConnected) return;
        pane.innerHTML = rowList(result.items.map((item) => ({
          title: request ? item.requestNo : joined([MODALITIES[item.modality] || item.modality, item.serialNo]),
          detail: item.clientName, date: request ? item.day : item.nextDueDate,
          href: linkTo(request ? '#service' : '#equipment-register', item.id)
        }))) + (page > 1 || result.more ? `<div class="dash-detail-pager">
          <button class="btn sm" type="button" data-previous ${page === 1 ? 'disabled' : ''}>Previous</button><span>Page ${page}</span>
          <button class="btn sm" type="button" data-next ${result.more ? '' : 'disabled'}>Next</button></div>` : '');
        $('[data-previous]', pane)?.addEventListener('click', () => render(page - 1));
        $('[data-next]', pane)?.addEventListener('click', () => render(page + 1));
      } catch (error) {
        if (mine !== detailRevision || !box.isConnected) return;
        pane.innerHTML = EMPTY(error.message, 'alert') + '<button class="btn sm" data-retry-detail>Try again</button>';
        $('[data-retry-detail]', pane).addEventListener('click', () => render(page));
      }
    };
    render(1);
  }

  return load(host, async () => {
    host.setAttribute('aria-busy', 'true');
    try {
      data = await get('/api/dashboard');
      draw();
    } finally {
      host.removeAttribute('aria-busy');
    }
  });
}

function header(user, profile, workFilters, hasPeriod, preset, range) {
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(now));
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = (user?.name || '').trim().split(/\s+/)[0];
  const actions = [];
  if (['admin', 'technical', 'accounts'].includes(profile.key)) actions.push(['Schedule visit', SCHEDULE + '/new']);
  if (can.editRequests() && profile.key === 'admin') actions.push(['New service request', '#service/new']);
  if (profile.key === 'accounts') actions.push(['Create invoice', '#accounts/new']);
  if (profile.key === 'engineer') actions.push(['My schedule', SCHEDULE]);
  if (profile.key === 'quality') actions.push(['View client records', '#client-dashboard']);
  if (profile.key === 'viewer') actions.push(['Due tracking', DUE]);
  return `<header class="dash-header">
    <div class="dash-top" data-dash-top><div class="dash-hero">
      <div class="dash-fx" aria-hidden="true"><i class="dash-blob b1"></i><i class="dash-blob b2"></i><i class="dash-blob b3"></i><i class="dash-scan"></i></div>
      <span class="dash-logo" aria-hidden="true"><img src="/images/logo-mark-hd.svg" alt=""></span>
      <div><h2>${esc(name ? `${greeting}, ${name}` : greeting)}</h2></div>
      <div class="dash-quick">${actions.map(([label, href], index) => `<a class="btn${index === 0 ? ' pri' : ''}" href="${esc(href)}">${esc(label)} ${icon('arrow')}</a>`).join('')}</div>
    </div></div>
    ${hasPeriod ? `<form class="dash-filters" aria-label="Dashboard analytics filters" novalidate>
      <label class="dash-filter"><span>Analytics period</span><select name="range" aria-label="Analytics period">${options(PRESETS, preset)}</select></label>
      <div class="dash-custom" data-custom hidden>
        <label class="dash-filter"><span>From</span><input name="from" type="date" value="${range.from}"></label>
        <label class="dash-filter"><span>To</span><input name="to" type="date" value="${range.to}"></label>
        <button class="btn sm" type="submit">Apply dates</button>
      </div>
      ${workFilters ? `<div class="dash-filter dash-client"><span>Client · QA and service</span>
        <div><div data-dashboard-client></div><button class="btn sm" type="button" data-client-clear hidden aria-label="Clear client filter">${icon('close')}</button></div></div>
        <label class="dash-filter"><span>Modality · QA and service</span><select name="modality" aria-label="Modality · QA and service">${options(MODALITIES, '', 'All modalities')}</select></label>` : ''}
      <span class="dash-filter-status" aria-live="polite" data-filter-status></span>
      <p class="dash-error" role="alert" data-date-error></p>
    </form>` : ''}
  </header>`;
}

const card = (label, value, note, tone, glyph, href) => summaryCard(label, value, note, { tone, glyph, href });
const balance = (label, value, note, href) => summaryCard(label, value, note, { tone: 'amber', glyph: 'shield', href, money: true });
const reviewUnavailable = () => card('Awaiting review', null, 'Review queue unavailable', 'amber', 'clock');
const daySchedule = (now) => SCHEDULE + query({ view: 'day', date: now });

function kpis(data, period, role) {
  const { summary, finance, visitCounts: visits, failedQa, today: now } = data;
  const visit = () => card(role === 'engineer' ? 'My visits today' : 'Today’s visits', visits.today,
    `${visits.completed} completed · ${visits.today - visits.completed} remaining`, 'blue', 'clock', daySchedule(now));
  const overdue = () => card('QA overdue', summary.overdue, plural(summary.dueSoon, 'machine') + ' due soon', 'red', 'alert', OVERDUE);
  const clients = () => card('Total clients', data.clients, summary ? plural(summary.unitsInService, 'machine') + ' in service' : 'Registered client records',
    'blue', 'shield', '#client-dashboard');
  const failed = () => card('Failed QA tests', failedQa.count, 'Machines with a latest failed outcome', 'red', 'alert', '#dashboard/failed-qa');
  const owed = () => balance('Outstanding amount', finance.outstanding, plural(finance.unpaidCount, 'unpaid invoice'), OUTSTANDING);
  // Four that need acting on, one for each letter of BECQ (see .dash-becq); total clients rarely changes and review is not built yet.
  if (role === 'admin') return [overdue(), visit(),
    card('Open requests', summary.openRequests, plural(summary.stuckRequests, 'stuck request'), 'blue', 'clock', '#service?view=board'), owed()];
  if (role === 'technical') return [overdue(), failed(), reviewUnavailable(), visit(),
    card('Active QA tests', data.activeQa, 'QA service items in progress', 'blue', 'spark', '#service?status=IN_PROGRESS'),
    card('Returned QA reports', null, 'Report workflow unavailable', 'amber', 'clock')];
  if (role === 'engineer') return [
    visit(), card('My pending QA tests', data.assignedQa.count, 'Pending and in-progress QA items', 'amber', 'spark', '#dashboard/my-qa'),
    card('My returned reports', null, 'Report workflow unavailable', 'amber', 'clock'),
    card('My overdue visits', visits.overdue, 'Scheduled work awaiting a start', 'red', 'alert', '#dashboard/urgent'),
    card('My completed QA items', period?.completedQa, 'Reports issued in the selected period', 'green', 'check', SCHEDULE + '/history'),
    card('My upcoming visits', visits.upcoming, 'Future scheduled work', 'blue', 'clock', SCHEDULE)
  ];
  if (role === 'accounts') {
    const totals = period && financeTotals(period.finance);
    return [
      balance('Total invoiced', totals?.invoiced, 'Issued in the selected period', '#accounts'),
      balance('Total collected', totals?.collections, 'Payments in the selected period', '#accounts/receipts'),
      owed(), card('Unpaid invoices', finance.unpaidCount, 'Current invoices with a balance', 'amber', 'clock', OUTSTANDING),
      card('Overdue invoices', finance.complete ? finance.overdueCount : null,
        finance.complete ? 'Outstanding past the due date' : 'Invoice list limit reached', 'red', 'alert', OUTSTANDING),
      balance('Total expenses', totals?.expenses, 'Recorded in the selected period', '#accounts/expenses')
    ];
  }
  if (role === 'quality') {
    const { aerb, nabh } = data.compliance;
    const count = (status) => aerb.find((row) => row.status === status)?.count || 0;
    const dates = (kind, test) => nabh.filter((row) => row.kind === kind && test(row.day)).length;
    return [
      card('Expired NABH validity', dates('NABH validity', (day) => day < now), 'Active clients', 'red', 'alert', '#dashboard/compliance'),
      card('NABH validity ending', dates('NABH validity', (day) => day >= now), 'Next 30 days', 'amber', 'clock', '#dashboard/compliance'),
      card('Upcoming NABH assessments', dates('NABH assessment', (day) => day >= now), 'Next 30 days', 'amber', 'clock', '#dashboard/compliance'),
      card('AERB applications', count('APPLIED'), 'Equipment marked applied', 'amber', 'shield', '#equipment-register')
    ];
  }
  if (role === 'viewer') return [
    clients(), overdue(), card('Open service requests', summary.openRequests, plural(summary.stuckRequests, 'stuck request'), 'blue', 'clock', '#service?view=board')
  ];
  return [];
}

function drawDashboard(data, period, range, role, periodError) {
  const cards = kpis(data, period, role);
  const chart = (title, draw, state) => {
    if (state && period) return draw();
    return panel(title, periodError ? EMPTY(periodError, 'alert') + '<button class="btn sm" type="button" data-period-retry>Retry analytics</button>' :
      EMPTY('Loading period data…'));
  };
  const team = (own = false) => chart(own ? 'My visit progress' : 'Engineer workload', () => workload(period, range, own), period?.workload);
  const finances = () => chart('Financial overview', () => financeChart(data, period, range), period?.finance);
  const widgets = {
    // Today over QA validity on the left, the week beside both on the right, so the two columns end level.
    admin: () => [attention(data, role), schedule(data, false, 'large'), upcoming(data, false, 'week'), equipment(data, 'large'), workQueue(data)],
    technical: () => [attention(data, role), qaFollowup(data), schedule(data), equipment(data),
      team(), upcoming(data), workQueue(data)],
    engineer: () => [attention(data, role), schedule(data, true), workQueue(data, true), team(true),
      upcoming(data, true)],
    quality: () => [attention(data, role), complianceTracker(data)],
    accounts: () => [attention(data, role), finances(), financeWidgets(data)],
    viewer: () => [attention(data, role), equipment(data)],
    unknown: () => [panel('Dashboard', EMPTY('No dashboard data is available for this role.'))]
  };
  const error = periodError && period ? `<div class="dash-period-error" role="status">Showing the last loaded period. <button class="btn sm" type="button" data-period-retry>Retry analytics</button></div>` : '';
  // Exactly four cards spell BECQ, one letter-shaped card each.
  return `${cards.length ? `<section class="dash-kpis${cards.length === 4 ? ' dash-becq' : ''}" aria-label="Key performance indicators">${cards.join('')}</section>` : ''}
    ${error}<div class="dash-grid">${widgets[role]().join('')}</div>`;
}
