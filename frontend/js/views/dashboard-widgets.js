import { AERB, ITEM_STATUS, MODALITIES, REQUEST_STATUS, badge, daysBetween, esc, fmtDate, fmtTime, icon, plural, query } from '../core.js';
import { joined } from '../domain.js';
import { rupees } from '../money.js';
import { bars, donut, groupByPeriod, number, percent, plot, validDay } from './dashboard-charts.js';

export const QA_BUCKETS = {
  VALID: ['Valid', 'green'], DUE_SOON: ['Due soon', 'amber'], OVERDUE: ['Overdue', 'red'], NO_QA: ['No QA record', 'grey']
};
const REQUEST_TONES = { NEW: 'amber', SCHEDULED: 'blue', IN_PROGRESS: 'purple', COMPLETED: 'green', CANCELLED: 'grey' };
export const SCHEDULE = '#scheduler';
export const DUE = '#equipment-register/due';
export const OUTSTANDING = '#accounts/outstanding';
export const EMPTY = (message, glyph = 'clock') => `<div class="dash-empty">${icon(glyph)}<p>${esc(message)}</p></div>`;
const dateLabel = (day) => validDay(day) ? fmtDate(day) : 'Date unavailable';
const periodLabel = ({ from, to }) => from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`;
export const linkTo = (path, id) => `${path}/${encodeURIComponent(id)}`;

const subtitle = (value) => value ? `<p class="dash-sub">${esc(value)}</p>` : '';
const openLink = (label, href) => href ? `<a class="dash-open" href="${esc(href)}">${esc(label)} ${icon('arrow')}</a>` : '';

export function panel(title, content, { span = 'half', sub, href, action = 'View all', glyph, className = '', focusKey } = {}) {
  return `<section class="dash-panel dash-span-${span} ${className}"${focusKey ? ` data-focus-section="${esc(focusKey)}" tabindex="-1"` : ''}>
    <header><div><h3>${glyph ? icon(glyph) : ''}${esc(title)}</h3>${subtitle(sub)}</div>${openLink(action, href)}</header>
    ${content}
  </section>`;
}

export function summaryCard(label, value, note, { tone = 'blue', glyph = 'spark', href, money = false } = {}) {
  const shown = value == null ? '–' : money ? rupees(value) : number(value);
  // --len lets a long amount (₹3,186.00) shrink to stay on one line instead of breaking in two.
  const content = `<span class="dash-kpi-head"><span class="dash-icon dash-${tone}">${icon(glyph)}</span>${href ? icon('arrow') : ''}</span>
    <span class="dash-kpi-label">${esc(label)}</span>
    <strong class="dash-kpi-value" style="--len:${String(shown).length}">${esc(shown)}</strong>
    <small>${esc(note || (value == null ? 'Data unavailable' : ''))}</small>`;
  const attrs = `class="dash-kpi dash-${tone}"`;
  return href ? `<a ${attrs} href="${esc(href)}">${content}</a>` : `<div ${attrs}>${content}</div>`;
}

export function rowList(rows, { empty = 'No records to display.', timeline = false } = {}) {
  if (!rows.length) return EMPTY(empty);
  return `<ul class="dash-rows${timeline ? ' dash-timeline' : ''}">${rows.map(({ title, detail, meta, date, tag, tone = 'blue', glyph, href, near }) => {
    const marker = glyph ? `<span class="dash-icon dash-${tone}">${icon(glyph)}</span>` : `<span class="dash-dot dash-${tone}" aria-hidden="true"></span>`;
    const content = `${marker}<span class="dash-row-copy"><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
      ${meta || tag || date ? `<span class="dash-row-meta">${tag ? badge(tag, tone === 'purple' ? 'blue' : tone) : ''}
        ${date ? `<time${near ? ' class="dash-near"' : ''} datetime="${esc(date)}">${esc(meta || dateLabel(date))}</time>` : meta ? `<small>${esc(meta)}</small>` : ''}</span>` : ''}`;
    return `<li>${href ? `<a href="${esc(href)}">${content}</a>` : `<div>${content}</div>`}</li>`;
  }).join('')}</ul>`;
}

const deadline = (now, day) => {
  if (!validDay(day)) return 'Date unavailable';
  const days = daysBetween(now, day);
  if (days < 0) return `${plural(-days, 'day')} overdue`;
  return days ? `${plural(days, 'day')} remaining` : 'Due today';
};

const equipmentName = (m) => joined([MODALITIES[m.modality] || m.modality, m.serialNo]);
const requestName = (r) => joined([r.requestNo, REQUEST_STATUS[r.status] || r.status]);
// NEW means no engineer yet; that is left unsaid rather than shown as a tag.
const visitStatus = (v) => v.status === 'NEW' ? '' : REQUEST_STATUS[v.status] || v.status;
const visitRow = (v, personal) => ({
  title: v.clientName,
  detail: joined([v.requestNo, v.modalities?.split(',').map((code) => MODALITIES[code] || code).join(', '), v.city, !personal && v.engineer]),
  date: v.date, tag: visitStatus(v), tone: REQUEST_TONES[v.status], href: linkTo('#scheduler/visit', v.id)
});
const failedRow = (m) => ({
  title: 'Latest QA failed', detail: joined([m.clientName, equipmentName(m)]), date: m.day,
  tone: 'red', tag: 'Follow-up', href: linkTo('#equipment-register', m.id)
});
const complianceRow = (item, now) => ({
  title: item.kind, detail: item.clientName, date: item.day, tag: deadline(now, item.day),
  tone: item.day < now ? 'red' : 'amber', href: linkTo('#client-dashboard', item.id)
});
const requestRow = (r) => ({
  title: r.clientName, detail: requestName(r), date: r.visitDate || r.requestDate,
  tag: r.stuck ? 'Stuck' : r.priority === 'URGENT' ? 'Urgent' : '',
  tone: r.stuck ? 'red' : r.priority === 'URGENT' ? 'amber' : REQUEST_TONES[r.status], href: linkTo('#service', r.id)
});
const billRow = (i, now) => ({
  title: i.clientName, detail: joined([i.invoiceNo, rupees(i.balance)]), date: i.dueDate,
  tag: deadline(now, i.dueDate), tone: i.overdue ? 'red' : 'amber', href: linkTo('#accounts/invoice', i.id)
});

/** "44d late", "Today", "3d left": the short form of a deadline for a compact alert. */
const shortDue = (now, day) => {
  if (!validDay(day)) return '';
  const days = daysBetween(now, day);
  return days < 0 ? `${-days}d late` : days ? `${days}d left` : 'Today';
};

/**
 * Compact alerts: a count for each kind on top, then one small card per alert with the client, what it is about and
 * how late it is. Worst first; six show and the rest fold away.
 */
function alertCards(items, now, empty, totals = {}) {
  if (!items.length) return EMPTY(empty, 'check');
  const kinds = new Map();
  items.forEach((a) => {
    const k = kinds.get(a.kind) || { n: 0, tone: a.tone };
    k.n += 1;
    if (a.tone === 'red') k.tone = 'red';
    kinds.set(a.kind, k);
  });
  // The server sends only the first few of some kinds; their chip shows the full count, so it matches the cards above.
  kinds.forEach((k, kind) => { if (totals[kind] > k.n) k.n = totals[kind]; });
  // Each kind of alert has its own colour (css/dashboard.css, by data-k), so the chips and cards tell kinds apart.
  const kindKey = (kind) => String(kind || '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  const chips = `<div class="att-sum">${[...kinds].map(([kind, k]) =>
    `<span class="att-chip dash-${k.tone}" data-k="${esc(kindKey(kind))}"><b>${k.n}</b>${esc(kind)}</span>`).join('')}</div>`;
  const card = (a, i) => {
    const due = shortDue(now, a.date);
    const body = `<span class="att-bar" aria-hidden="true"></span>
      <span class="att-copy"><b>${esc(a.who || a.kind)}</b><small>${esc(joined([a.kind, a.what]))}</small></span>
      ${due ? `<span class="att-due"${a.date ? ` title="${esc(dateLabel(a.date))}"` : ''}>${esc(due)}</span>` : ''}`;
    const k = esc(kindKey(a.kind));
    return `<li style="--i:${i}">${a.href ? `<a class="att-card dash-${a.tone}" data-k="${k}" href="${esc(a.href)}">${body}</a>` : `<div class="att-card dash-${a.tone}" data-k="${k}">${body}</div>`}</li>`;
  };
  const shown = `<ul class="att-list">${items.slice(0, 6).map(card).join('')}</ul>`;
  const more = items.length > 6 ? `<details class="dash-more att-more"><summary>Show ${esc(plural(items.length - 6, 'more alert'))}</summary><ul class="att-list">${items.slice(6).map(card).join('')}</ul></details>` : '';
  return chips + shown + more;
}

const EXPIRY_PAGES = {
  'Instrument calibration': '#compliance/instruments', 'RSO certificate': '#staff-management/people',
  'TLD exchange': '#staff-management/people', Licence: '#compliance/aerb'
};

export function attention(data, role) {
  const { today: now, finance, failedQa, compliance, workQueue, equipmentAlerts, summary, reviews, expiries } = data;
  // Only overdue machines need attention. Machines merely due soon (next 60 days) are counted on the QA overdue card
  // and in Equipment QA validity; the server's short list would otherwise show just the first one or two of them.
  const items = [
    ...(equipmentAlerts || []).filter((m) => m.dueStatus === 'OVERDUE').map((m) => ({
      kind: 'QA overdue', who: m.clientName, what: equipmentName(m), date: m.nextDueDate,
      tone: QA_BUCKETS[m.dueStatus]?.[1] || 'red', href: linkTo('#equipment-register', m.id)
    })),
    ...(failedQa?.items || []).map((m) => ({
      kind: 'QA failed', who: m.clientName, what: equipmentName(m), date: m.day, tone: 'red', href: linkTo('#equipment-register', m.id)
    })),
    ...(reviews?.items || []).map((r) => ({
      kind: 'Awaiting review', who: r.clientName || r.qaNo, what: joined([r.qaNo, r.serialNo]), date: '', tone: 'amber',
      href: linkTo('#report', r.id)
    })),
    ...(expiries || []).map((e) => ({
      kind: e.kind, who: e.who, what: e.what, date: e.day || '', tone: !e.day || e.day < now ? 'red' : 'amber',
      href: EXPIRY_PAGES[e.kind]
    })),
    ...(compliance?.nabh || []).slice(0, 7).map((item) => ({
      kind: item.kind, who: item.clientName, what: '', date: item.day, tone: item.day < now ? 'red' : 'amber', href: linkTo('#client-dashboard', item.id)
    })),
    ...(workQueue || []).filter((r) => r.stuck || r.priority === 'URGENT').map((r) => {
      const date = r.visitDate || r.requestDate;
      const overdue = r.stuck && r.status === 'SCHEDULED' && validDay(date) && date < now;
      return { kind: overdue ? 'Visit overdue' : r.stuck ? 'Request stuck' : 'Urgent request', who: r.clientName, what: requestName(r),
        date: overdue ? date : '', tone: 'red', href: linkTo('#service', r.id) };
    }),
    ...(finance?.overdueInvoices || []).map((i) => ({
      kind: 'Invoice overdue', who: i.clientName, what: joined([i.invoiceNo, rupees(i.balance)]), date: i.dueDate, tone: 'red',
      href: linkTo('#accounts/invoice', i.id)
    }))
  ].sort((a, b) => Number(b.tone === 'red') - Number(a.tone === 'red') || (a.date || '').localeCompare(b.date || ''));
  const title = {
    engineer: 'My urgent work', quality: 'Critical compliance alerts', accounts: 'Payment and outstanding alerts'
  }[role] || 'Needs attention';
  const href = { engineer: SCHEDULE + '/history', quality: '#client-dashboard', accounts: OUTSTANDING }[role] || DUE;
  const empty = role === 'quality' ? 'No overdue or upcoming deadlines recorded.' : finance && !finance.complete
    ? 'No critical alerts in the invoices available here.' : 'No critical alerts. Everything is up to date.';
  return panel(title, alertCards(items, now, empty, {
    'QA overdue': summary?.overdue, 'Awaiting review': reviews?.pending,
    ...Object.fromEntries((expiries || []).map((e) => [e.kind, e.count]))
  }), { span: 'full', href, glyph: 'alert', className: 'dash-attention', focusKey: 'urgent', action: {
    engineer: 'View visit history', quality: 'View clients', accounts: 'View outstanding'
  }[role] || 'View due tracking' });
}

const CHEVRON = '<svg class="dtl-chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const modalityNames = (v) => (v.modalities || '').split(',').filter(Boolean).map((code) => MODALITIES[code] || code).join(', ');

/**
 * Today's visits as a timeline: the engineer's initials (or a clock while no one is assigned) on a line that draws
 * itself downward as the rows appear one after another. A row opens in place to show the request, machines and city,
 * with a link to the visit. Without motion when the user asks for less.
 */
function visitTimeline(all, personal, total = all.length) {
  // total is the day's full count (the list itself stops at 12), so it matches the Today's visits card.
  const day = `<div class="dtl-day" role="heading" aria-level="4"><span>Today</span><span class="dtl-count">${esc(plural(Math.max(total, all.length), 'visit'))}</span></div>`;
  const rows = all.map((v, i) => {
    const tone = REQUEST_TONES[v.status] || 'blue';
    const who = personal ? '' : v.engineer;
    const mark = who ? esc(initialsOf(who)) : icon('clock');
    const title = personal ? `Visit at <b>${esc(v.clientName)}</b>`
      : who ? `<b>${esc(who)}</b> visits ${esc(v.clientName)}` : `<b>${esc(v.clientName)}</b>`;
    const machines = modalityNames(v);
    const facts = [['Request', v.requestNo], ['Machines', machines], ['City', v.city], ...(personal ? [] : [['Engineer', v.engineer]])]
      .filter(([, value]) => value).map(([k, value]) => `<div><dt>${esc(k)}</dt><dd>${esc(value)}</dd></div>`).join('');
    return `<li class="dtl-item" style="--i:${i}">
      <span class="dtl-mark dash-${tone}" aria-hidden="true">${mark}</span>${i < all.length - 1 ? '<span class="dtl-seg" aria-hidden="true"></span>' : ''}
      <details class="dtl-row"><summary>
        <span class="dtl-text"><span class="dtl-title">${title}</span><span class="dtl-meta">${esc(joined([v.requestNo, machines]))}</span></span>
        ${visitStatus(v) ? `<span class="dtl-tag dash-${tone}">${esc(visitStatus(v))}</span>` : ''}${CHEVRON}
      </summary><div class="dtl-detail"><dl>${facts}</dl><a class="dtl-open" href="${esc(linkTo('#scheduler/visit', v.id))}">Open visit ${icon('arrow')}</a></div></details>
    </li>`;
  }).join('');
  return `<div class="dtl">${day}<ol class="dtl-list">${rows}</ol></div>`;
}

export function schedule(data, personal, span = 'small') {
  const all = data.visits.today;
  const content = all.length ? visitTimeline(all, personal, data.visitCounts?.today) : EMPTY('No visits scheduled for today.');
  return panel(personal ? 'My schedule today' : 'Today’s schedule', content, {
    span, href: SCHEDULE + query({ view: 'day', date: data.today }), action: 'View schedule', sub: dateLabel(data.today),
    className: 'dash-today'
  });
}

export function equipment(data, span = 'large') {
  const items = Object.entries(QA_BUCKETS).map(([status, [label, tone]]) => ({
    label, tone, value: data.equipment.filter((row) => row.dueStatus === status).reduce((sum, row) => sum + row.count, 0),
    detail: 'equipment:' + status
  }));
  return panel('Equipment QA validity', data.equipment.length ? donut(items, 'equipment') : EMPTY('No equipment records available.'), {
    span, sub: 'Machines at active clients', href: DUE, className: 'dash-validity', action: 'Due tracking'
  });
}

export function modalities(data) {
  const totals = new Map();
  data.equipment.forEach((row) => totals.set(row.modality, (totals.get(row.modality) || 0) + row.count));
  const items = [...totals].sort((a, b) => b[1] - a[1]).map(([code, value]) => ({
    label: MODALITIES[code] || code, value, tone: 'blue', href: '#equipment-register' + query({ modality: code })
  }));
  return panel('Equipment by modality', items.length ? bars(items, { total: data.equipment.reduce((sum, row) => sum + row.count, 0) }) :
    EMPTY('No applicable equipment.'), { span: 'full', href: '#equipment-register', sub: 'Machines at active clients', className: 'dash-modality' });
}

export function requests(period, range) {
  const counts = Object.fromEntries(period.requests.map((row) => [row.status, row.count]));
  const total = period.requests.reduce((sum, row) => sum + row.count, 0);
  const items = Object.entries(REQUEST_STATUS).map(([key, label]) => ({
    label, value: counts[key] || 0, tone: REQUEST_TONES[key], detail: 'requests:' + key
  }));
  return panel('Service request status', total ? bars(items, { total }) : EMPTY('No requests match this period.'), {
    span: 'small', sub: `${periodLabel(range)} · ${number(total)} requests${total ? ` · ${percent(counts.COMPLETED || 0, total)} completed` : ''}`,
    href: '#service' + query({ from: range.from, to: range.to }), action: 'View service'
  });
}

export function qaPerformance(period, range) {
  const series = [{ key: 'PASS', label: 'Passed', tone: 'green' }, { key: 'FAIL', label: 'Failed', tone: 'red' }];
  const items = groupByPeriod(period.qa, range, series.map((s) => s.key), 'result', 'count');
  const caption = period.qa.length ? ' · ' + plural(period.qa.reduce((sum, row) => sum + row.count, 0), 'recorded result') : '';
  return panel('QA performance', period.qa.length ? plot(items, series, { kind: 'bar', label: 'Passed and failed QA tests by test date' }) :
    EMPTY('No pass or fail outcomes match this period.'), { span: 'large', sub: periodLabel(range) + caption });
}

export function workload(period, range, personal) {
  const row = period.workload[0];
  const items = period.workload.map((w) => ({
    label: w.engineer, value: w.assigned, tone: 'blue',
    note: `${w.pending} pending · ${w.inProgress} in progress · ${w.completed} completed${w.overdue ? ` · ${w.overdue} overdue` : ''}`,
    href: SCHEDULE + query({ view: 'week', date: range.from, engineer: w.engineerId })
  }));
  const own = row && donut([
    { label: 'Pending', value: row.pending, tone: 'amber' },
    { label: 'In progress', value: row.inProgress, tone: 'purple' },
    { label: 'Completed', value: row.completed, tone: 'green' }
  ], 'visits');
  return panel(personal ? 'My visit progress' : 'Engineer workload', (personal ? own : items.length && bars(items)) ||
    EMPTY('No engineer assignments in this period.'), { span: 'large', sub: periodLabel(range), href: SCHEDULE, action: 'View schedule' });
}

/** Monday to Sunday of the week that holds day (YYYY-MM-DD). Worked out from today, so it moves on by itself each Monday. */
export function weekOf(day) {
  const date = new Date(`${day}T00:00:00Z`);
  const monday = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  return { from: monday.toISOString().slice(0, 10), to: sunday.toISOString().slice(0, 10) };
}

// Today's and tomorrow's visits say so in words.
const nearDay = (day, now) => {
  const next = new Date(Date.parse(`${now}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return day === now ? { meta: 'Today', near: true } : day === next ? { meta: 'Tomorrow', near: true } : {};
};

// This week's visits only, today to Sunday.
export function upcoming(data, personal, span = 'full') {
  const { visits, today: now } = data;
  const week = weekOf(now);
  const rows = [...(visits?.today || []), ...(visits?.upcoming || [])]
    .filter((v) => v.date >= now && v.date <= week.to)
    .map((v) => ({ ...visitRow(v, personal), ...nearDay(v.date, now) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return panel(personal ? 'My visits this week' : 'This week’s schedule', rowList(rows, {
    timeline: true, empty: 'No visits scheduled for the rest of this week.'
  }), { span, sub: periodLabel(week), href: SCHEDULE + query({ view: 'week', date: now }), action: 'View week' });
}

export function complianceTracker(data) {
  const { compliance, today: now } = data;
  const tones = { REGISTRATION: 'green', LICENCE: 'green', APPLIED: 'amber', NOT_YET_APPLIED: 'grey' };
  const aerb = Object.fromEntries(compliance.aerb.map((row) => [row.status, row.count]));
  const lines = Object.entries(AERB).map(([key, label]) => ({
    title: label, tag: number(aerb[key] || 0), tone: tones[key]
  }));
  const dates = compliance.nabh.map((item) => complianceRow(item, now)).slice(0, 6);
  return [
    panel('AERB equipment status', rowList(lines), {
      span: 'small', sub: 'Registration and licence states on equipment records', href: '#equipment-register', action: 'View equipment'
    }),
    panel('NABH client deadlines', rowList(dates, { timeline: true, empty: 'No overdue or upcoming NABH dates.' }), {
      span: 'large', sub: 'Overdue and next 30 days', href: '#client-dashboard', action: 'View clients', focusKey: 'compliance'
    })
  ].join('');
}

export function workQueue(data, personal) {
  const pending = data.assignedQa?.items.map((r) => ({
    title: r.clientName, detail: joined([r.requestNo, equipmentName(r)]), date: r.date,
    tag: ITEM_STATUS[r.status], tone: r.status === 'IN_PROGRESS' ? 'blue' : 'amber', href: linkTo('#service', r.id)
  }));
  // The office sees the review queue (dashboard-queue.js, mounted after drawing); engineers keep their own list.
  const work = personal ? panel('My assigned requests', rowList(data.workQueue.map(requestRow), { empty: 'No open requests assigned to you.' }),
    { span: 'large', href: SCHEDULE, action: 'View schedule' })
    : panel('Open service requests', '<div data-request-queue></div>', { span: 'full', href: '#service?view=board', action: 'View board', className: 'dash-queue' });
  return work + (personal ? panel('My pending QA tests', rowList(pending, { empty: 'No pending QA tests assigned to you.' }), {
    span: 'small', sub: plural(data.assignedQa.count, 'open QA item'), focusKey: 'my-qa'
  }) : '');
}

/** The engineer's own reports sent back by the reviewer, each opening the report with the reviewer's note. */
export function returnedReports(data) {
  const rows = data.returnedReports.items.map((r) => ({
    title: r.clientName || r.qaNo, detail: joined([r.qaNo, r.serialNo, r.note]), date: r.day,
    tag: 'Returned', tone: 'amber', href: linkTo('#report', r.id)
  }));
  return panel('My returned reports', rowList(rows, { empty: 'No reports returned to you.' }), {
    span: 'small', sub: plural(data.returnedReports.count, 'returned report'), focusKey: 'my-returned'
  });
}

export function qaFollowup(data) {
  return panel('Failed QA follow-up', rowList(data.failedQa.items.map(failedRow), { empty: 'No active machines with a latest recorded failure.' }), {
    span: 'small', sub: 'Latest recorded QA outcome per active machine', focusKey: 'failed-qa'
  });
}

export function financeChart(data, period, range) {
  const series = [
    { key: 'invoiced', label: 'Invoiced', tone: 'purple' }, { key: 'collections', label: 'Collections', tone: 'blue' },
    { key: 'expenses', label: 'Expenses', tone: 'amber' }
  ];
  const { invoiced, collections } = financeTotals(period.finance);
  const metrics = [['Invoiced', invoiced], ['Collected', collections], ['Current outstanding', data.finance.outstanding]];
  const summary = `<dl class="dash-fin-summary">${metrics.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(rupees(value))}</dd></div>`).join('')}</dl>`;
  const points = groupByPeriod(period.finance, range, series.map((s) => s.key), 'kind', 'amount');
  return panel('Financial overview', summary + (period.finance.length ? plot(points, series, {
    kind: 'line', label: 'Invoiced amounts, cash collections and expenses', format: rupees, money: true
  }) : EMPTY('No financial transactions available for this period.')), {
    span: 'large', sub: periodLabel(range), href: '#accounts', action: 'View accounts'
  });
}

export function financeTotals(rows) {
  const totals = { invoiced: 0, collections: 0, expenses: 0 };
  for (const row of rows) {
    if (Object.hasOwn(totals, row.kind)) totals[row.kind] += Math.round(Number(row.amount) * 100);
  }
  return Object.fromEntries(Object.entries(totals).map(([key, amount]) => [key, amount / 100]));
}

export function financeWidgets(data) {
  const f = data.finance;
  const invoiceStatus = [
    { label: 'Paid', value: f.paymentStatus.PAID || 0, tone: 'green' },
    { label: 'Partially paid', value: f.paymentStatus.PART_PAID || 0, tone: 'blue' },
    { label: 'Unpaid', value: f.paymentStatus.UNPAID || 0, tone: 'amber' }
  ].map((item) => ({ ...item, href: '#accounts' }));
  const balances = f.balances.map((b) => ({
    label: b.clientName, value: b.balance, tone: 'blue', href: linkTo('#client-dashboard', b.clientId),
    note: joined([plural(b.invoices, 'unpaid invoice'), b.oldestDue && `Oldest due ${dateLabel(b.oldestDue)}`])
  }));
  const payments = f.payments.map((p) => ({
    title: p.clientName, detail: joined([p.invoiceNo, rupees(p.amount)]), date: p.day, tone: 'green', href: linkTo('#accounts/invoice', p.invoiceId)
  }));
  const quotes = f.quotations.map((qt) => ({
    title: qt.clientName, detail: joined([qt.quoteNo, rupees(qt.total)]), date: qt.validUntil,
    tag: 'Sent', tone: 'amber', href: linkTo('#accounts/quotation', qt.id)
  }));
  const dues = f.upcomingInvoices.map((i) => billRow(i, data.today));
  return [
    panel('Invoice payment status', invoiceStatus.some((item) => item.value) ? donut(invoiceStatus, 'issued') : EMPTY('No issued invoices.'), {
      span: 'small', href: '#accounts', action: 'View invoices', sub: f.complete ? 'Current issued invoices' : 'Latest 500 issued invoices'
    }),
    panel('Outstanding client balances', balances.length ? bars(balances, { format: rupees }) : EMPTY('No clients have an unpaid balance.'), {
      span: 'large', href: OUTSTANDING, action: 'View outstanding', sub: plural(data.clients, 'registered client')
    }),
    panel('Recent payments', rowList(payments, { empty: 'No recorded payments.' }), { span: 'small', href: '#accounts/receipts' }),
    panel('Pending quotations', rowList(quotes, { empty: 'No valid sent quotations awaiting a response.' }), { href: '#accounts/quotations' }),
    panel('Upcoming payment due dates', rowList(dues, { empty: 'No upcoming invoice due dates in this list.' }), { href: OUTSTANDING })
  ].join('');
}

const AUDIT_LABELS = {
  CLIENT: ['Client', '#client-dashboard'], EQUIPMENT: ['Equipment', '#equipment-register'],
  SERVICE_REQUEST: ['Service request', '#service'], VISIT: ['Visit', '#scheduler/visit'],
  INVOICE: ['Invoice', '#accounts/invoice'], RECEIPT: ['Payment', '#accounts/invoice'], QUOTATION: ['Quotation', '#accounts/quotation']
};
const ACTION_LABELS = {
  CREATE: 'created', UPDATE: 'updated', CANCEL: 'cancelled', REACTIVATE: 'reactivated', DEACTIVATE: 'deactivated',
  STATUS: 'status changed', QA_RESULT: 'outcome recorded', CONVERT: 'converted', REPORT_ISSUED: 'report issued', RESCHEDULE: 'rescheduled'
};

export function activity(data, personal) {
  const rows = data.activity.filter((row) => Object.hasOwn(AUDIT_LABELS, row.entity)).map((row) => {
    const [label, path] = AUDIT_LABELS[row.entity];
    const title = (row.action === 'QA_RESULT' ? 'QA' : label) + ' ' + (ACTION_LABELS[row.action] || 'updated');
    return {
      title, detail: joined([row.reference, row.actor]), date: Number.isFinite(Date.parse(row.at)) ? row.at : '',
      meta: Number.isFinite(Date.parse(row.at)) ? fmtTime(row.at) : '',
      glyph: row.action === 'CREATE' || row.action === 'REPORT_ISSUED' ? 'check' : 'clock',
      href: linkTo(path, row.entity === 'RECEIPT' ? row.invoiceId : row.recordId)
    };
  });
  return panel(personal ? 'My recent activity' : 'Recent activity', activityStack(rows.slice(0, 8)), { span: 'full' });
}

/** Recent changes as a stack of cards that fans out on hover or focus, and on tap for touch screens. */
function activityStack(rows) {
  if (!rows.length) return EMPTY('No recent activity to display.');
  const cards = rows.map((row) => {
    const body = `<span class="dash-stack-top"><b>${esc(row.title)}</b><span class="dash-stack-tag">${icon(row.glyph)}</span></span>
      <small>${row.meta ? `<time datetime="${esc(row.date)}">${esc(row.meta)}</time> · ` : ''}${esc(row.detail || '')}</small>`;
    return `<li>${row.href ? `<a class="dash-stack-card" href="${esc(row.href)}">${body}</a>` : `<div class="dash-stack-card">${body}</div>`}</li>`;
  }).join('');
  return `<div class="dash-stack">
    <ol class="dash-stack-cards">${cards}</ol>
    <button type="button" class="dash-stack-foot" aria-expanded="false" data-stack-toggle>
      <span class="dash-stack-count">${esc(number(rows.length))}</span>
      <span class="dash-stack-swap"><span class="a">Latest updates</span><span class="b">Newest first ${icon('arrow')}</span></span>
    </button>
  </div>`;
}
