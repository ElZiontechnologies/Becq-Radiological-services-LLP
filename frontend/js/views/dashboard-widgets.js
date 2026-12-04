import { AERB, ITEM_STATUS, MODALITIES, REQUEST_STATUS, badge, daysBetween, esc, fmtDate, fmtTime, icon, plural, query } from '../core.js';
import { joined } from '../domain.js';
import { rupees } from '../money.js';
import { bars, donut, groupByPeriod, number, percent, plot, validDay } from './dashboard-charts.js';

export const QA_BUCKETS = {
  VALID: ['Valid', 'green'], DUE_SOON: ['Due soon', 'amber'], OVERDUE: ['Overdue', 'red'], NO_QA: ['No QA record', 'grey']
};
export const REQUEST_TONES = { NEW: 'amber', SCHEDULED: 'blue', IN_PROGRESS: 'purple', COMPLETED: 'green', CANCELLED: 'grey' };
export const SCHEDULE = '#scheduler';
export const DUE = '#equipment-register/due';
export const OUTSTANDING = '#accounts/outstanding';
export const EMPTY = (message, glyph = 'clock') => `<div class="dash-empty">${icon(glyph)}<p>${esc(message)}</p></div>`;
export const dateLabel = (day) => validDay(day) ? fmtDate(day) : 'Date unavailable';
export const periodLabel = ({ from, to }) => from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`;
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
  const content = `<span class="dash-kpi-head"><span class="dash-icon dash-${tone}">${icon(glyph)}</span>${href ? icon('arrow') : ''}</span>
    <span class="dash-kpi-label">${esc(label)}</span>
    <strong class="dash-kpi-value">${value == null ? '–' : esc(money ? rupees(value) : number(value))}</strong>
    <small>${esc(note || (value == null ? 'Data unavailable' : ''))}</small>`;
  const attrs = `class="dash-kpi dash-${tone}"`;
  return href ? `<a ${attrs} href="${esc(href)}">${content}</a>` : `<div ${attrs}>${content}</div>`;
}

export function rowList(rows, { empty = 'No records to display.', timeline = false } = {}) {
  if (!rows.length) return EMPTY(empty);
  return `<ul class="dash-rows${timeline ? ' dash-timeline' : ''}">${rows.map(({ title, detail, meta, date, tag, tone = 'blue', glyph, href }) => {
    const marker = glyph ? `<span class="dash-icon dash-${tone}">${icon(glyph)}</span>` : `<span class="dash-dot dash-${tone}" aria-hidden="true"></span>`;
    const content = `${marker}<span class="dash-row-copy"><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
      ${meta || tag || date ? `<span class="dash-row-meta">${tag ? badge(tag, tone === 'purple' ? 'blue' : tone) : ''}
        ${date ? `<time datetime="${esc(date)}">${esc(meta || dateLabel(date))}</time>` : meta ? `<small>${esc(meta)}</small>` : ''}</span>` : ''}`;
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
const visitStatus = (v) => v.status === 'NEW' ? 'Engineer to assign' : REQUEST_STATUS[v.status] || v.status;
const visitRow = (v, personal) => ({
  title: v.clientName,
  detail: joined([v.requestNo, v.modalities?.split(',').map((code) => MODALITIES[code] || code).join(', '), v.city, !personal && (v.engineer || 'To be assigned')]),
  date: v.date, tag: visitStatus(v), tone: REQUEST_TONES[v.status], href: linkTo('#scheduler/visit', v.id)
});
const renewalRow = (m, now) => ({
  title: m.dueStatus === 'OVERDUE' ? 'Equipment QA overdue' : 'Equipment QA due',
  detail: joined([m.clientName, equipmentName(m)]), date: m.nextDueDate, tag: deadline(now, m.nextDueDate),
  tone: QA_BUCKETS[m.dueStatus]?.[1], href: linkTo('#equipment-register', m.id)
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

export function attention(data, role) {
  const { today: now, finance, failedQa, compliance, workQueue, equipmentAlerts } = data;
  const items = [
    ...(equipmentAlerts || []).map((m) => renewalRow(m, now)),
    ...(failedQa?.items || []).map(failedRow),
    ...(compliance?.nabh || []).slice(0, 7).map((item) => complianceRow(item, now)),
    ...(workQueue || []).filter((r) => r.stuck || r.priority === 'URGENT').map((r) => {
      const row = requestRow(r);
      const overdue = r.stuck && r.status === 'SCHEDULED' && validDay(row.date) && row.date < now;
      return { ...row, title: overdue ? 'Overdue visit' : 'Service request needs attention',
        detail: joined([r.clientName, row.detail]), tag: overdue ? deadline(now, row.date) : row.tag };
    }),
    ...(finance?.overdueInvoices || []).map((i) => {
      const row = billRow(i, now);
      return { ...row, title: 'Invoice overdue', detail: joined([i.clientName, row.detail]) };
    })
  ].sort((a, b) => Number(b.tone === 'red') - Number(a.tone === 'red') || (a.date || '').localeCompare(b.date || ''));
  const title = {
    engineer: 'My urgent work', quality: 'Critical compliance alerts', accounts: 'Payment and outstanding alerts'
  }[role] || 'Requires immediate attention';
  const href = { engineer: SCHEDULE + '/history', quality: '#client-dashboard', accounts: OUTSTANDING }[role] || DUE;
  const empty = role === 'quality' ? 'No overdue or upcoming NABH deadlines recorded.' : finance && !finance.complete
    ? 'No critical alerts in the invoices available here.' : 'No critical alerts. Everything is up to date.';
  const content = rowList(items.slice(0, 6), { empty });
  const more = items.length > 6 ? `<details class="dash-more"><summary>Show more alerts</summary>${rowList(items.slice(6))}</details>` : '';
  return panel(title, content + more, { span: 'full', href, glyph: 'alert', className: 'dash-attention', focusKey: 'urgent', action: {
    engineer: 'View visit history', quality: 'View clients', accounts: 'View outstanding'
  }[role] || 'View due tracking' });
}

export function schedule(data, personal) {
  const all = data.visits.today;
  const empty = 'No visits scheduled for today.';
  const rows = rowList(all.slice(0, 5).map((v) => visitRow(v, personal)), { timeline: true, empty });
  const more = all.length > 5 ? `<details class="dash-more"><summary>Show more visits</summary>${rowList(all.slice(5).map((v) => visitRow(v, personal)), { timeline: true })}</details>` : '';
  return panel(personal ? 'My schedule today' : 'Today’s schedule', rows + more, {
    span: 'small', href: SCHEDULE + query({ view: 'day', date: data.today }), action: 'View schedule', sub: dateLabel(data.today)
  });
}

export function equipment(data) {
  const items = Object.entries(QA_BUCKETS).map(([status, [label, tone]]) => ({
    label, tone, value: data.equipment.filter((row) => row.dueStatus === status).reduce((sum, row) => sum + row.count, 0),
    detail: 'equipment:' + status
  }));
  return panel('Equipment QA validity', data.equipment.length ? donut(items, 'equipment') : EMPTY('No equipment records available.'), {
    span: 'large', sub: 'Machines at active clients', href: DUE, action: 'Due tracking'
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

export function upcoming(data, personal) {
  const { visits, renewals, compliance, today: now } = data;
  const rows = [
    ...(visits?.upcoming || []).map((v) => visitRow(v, personal)),
    ...(renewals || []).map((m) => renewalRow(m, now)),
    ...(compliance?.nabh || []).filter((item) => item.day >= now).map((item) => complianceRow(item, now))
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 7);
  return panel(personal ? 'My upcoming visits' : 'Upcoming visits and renewals', rowList(rows, {
    timeline: true, empty: 'No upcoming events in the next 30 days.'
  }), { span: personal ? 'full' : 'small', sub: 'Next 30 days', href: SCHEDULE, action: 'View schedule' });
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
    : panel('Open service requests', '<div data-request-queue></div>', { span: 'large', href: '#service?view=board', action: 'View board', className: 'dash-queue' });
  return work + (personal ? panel('My pending QA tests', rowList(pending, { empty: 'No pending QA tests assigned to you.' }), {
    span: 'small', sub: plural(data.assignedQa.count, 'open QA item'), focusKey: 'my-qa'
  }) : '');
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
