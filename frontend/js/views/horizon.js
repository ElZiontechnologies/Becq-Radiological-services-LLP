/* QA horizon: every machine as a point on its exact due date, one lane per modality, over the next 12 months. */
import { $, $$, MODALITIES, badge, dueBadge, esc, fmtDate, modality, plural, today } from '../core.js';
import { hoverCards } from '../hover.js';

const FULL_MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const utc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d || 1)); };
const weekday = (iso) => WEEKDAY.format(utc(iso));
const daysIn = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const TONE = { OVERDUE: 'red', DUE_SOON: 'amber', VALID: 'blue' };
const MAX_LISTED = 7;

/** "8 days overdue", "Due today", "47 days left". */
const left = (m) => m.daysLeft < 0 ? `${plural(-m.daysLeft, 'day')} overdue` : m.daysLeft === 0 ? 'Due today' : `${plural(m.daysLeft, 'day')} left`;

const bigDate = (iso) => { const [, m, d] = iso.split('-').map(Number); return `<div class="hv-date"><b>${d}</b><span>${esc(FULL_MONTH.format(utc(iso)).slice(0, 3))}</span></div>`; };

function machineCard(m) {
  return `<div class="hv-head">${bigDate(m.nextDueDate)}<div><b>${esc(weekday(m.nextDueDate))}, ${fmtDate(m.nextDueDate)}</b><span class="hv-left ${TONE[m.dueStatus]}">${left(m)}</span></div></div>
    <div class="hv-title">${modality(m.modality)}</div>
    <dl class="hv-facts"><div><dt>Hospital</dt><dd>${esc(m.clientName)}, ${esc(m.clientCity)}</dd></div><div><dt>Serial no.</dt><dd>${esc(m.serialNo)}</dd></div>
    <div><dt>Machine</dt><dd>${esc([m.make, m.model].filter(Boolean).join(' ') || '–')}</dd></div><div><dt>Last QA</dt><dd>${fmtDate(m.lastQaDate)}</dd></div></dl>
    ${m.openRequest ? `<p class="hv-foot">Already in ${esc(m.openRequest)}</p>` : '<p class="hv-foot">Not in a request yet</p>'}`;
}

function listCard(title, sub, machines, total) {
  const shown = machines.slice(0, MAX_LISTED);
  return `<div class="hv-title"><b>${esc(title)}</b><span>${esc(sub)}</span></div>
    ${shown.length ? `<ul class="hv-list">${shown.map((m) => `<li>${bigDate(m.nextDueDate)}<div><b>${esc(m.serialNo)}</b><span>${esc(MODALITIES[m.modality])} · ${esc(m.clientName)}</span></div><em class="${TONE[m.dueStatus]}">${left(m)}</em></li>`).join('')}</ul>` : '<p class="hv-foot">Nothing due. A free month.</p>'}
    ${total > shown.length ? `<p class="hv-foot">and ${total - shown.length} more. Click to see all.</p>` : ''}`;
}

/** Machines whose points would touch become one point with a number. */
function cluster(points, width) {
  const groups = [];
  for (const p of [...points].sort((a, b) => a.x - b.x)) {
    const last = groups[groups.length - 1];
    if (last && (p.x - last.x) * width < 20) last.machines.push(p.machine);
    else groups.push({ x: p.x, machines: [p.machine] });
  }
  return groups;
}

export function drawHorizon(el, months, machines, state) {
  const keys = months.months.map((m) => m.month);
  const now = today();
  const lanes = Object.keys(MODALITIES).filter((k) => machines.some((m) => m.modality === k));
  const overdue = machines.filter((m) => m.dueStatus === 'OVERDUE');
  const truncated = months.overdue + months.months.reduce((n, m) => n + m.count, 0) > machines.length;
  const laneRows = (lane) => lanes.map((k) => `<div class="hz-lane" data-lane="${lane}:${k}"></div>`).join('');

  el.innerHTML = `<div class="hz-wrap"><div class="hz">
    <div class="hz-labels"><div class="hz-head"></div>${lanes.map((k) => `<div class="hz-lane">${modality(k)}</div>`).join('')}</div>
    <div class="hz-over"><a class="hz-col red${state.bucket === 'OVERDUE' ? ' on' : ''}" href="#equipment-register/due?tab=OVERDUE" data-month="OVERDUE" aria-label="Overdue: ${plural(months.overdue, 'machine')}"><b>${months.overdue}</b><span>Overdue</span></a><div class="hz-head"></div>${laneRows('over')}</div>
    <div class="hz-track"><div class="hz-cols">${months.months.map((m) => `<a class="hz-col${state.month === m.month ? ' on' : ''}${m.count ? '' : ' none'}" href="#equipment-register/due?month=${m.month}" data-month="${m.month}" aria-label="${esc(FULL_MONTH.format(utc(m.month)))}: ${plural(m.count, 'machine')}"><b>${m.count}</b><span>${esc(FULL_MONTH.format(utc(m.month)).slice(0, 3))} ${m.month.slice(0, 4)}</span></a>`).join('')}</div>
      <div class="hz-head"></div>${laneRows('track')}<div class="hz-today" aria-hidden="true"><span>Today</span></div></div></div></div>
    <div class="hz-legend"><span><i class="red"></i>Overdue</span><span><i class="amber"></i>Due soon</span><span><i class="blue"></i>Later</span><span class="hz-tip">Hover a point or a month for exact dates</span>${truncated ? `<span>Points show the ${machines.length} soonest machines; month totals are complete.</span>` : ''}</div>`;

  const position = (m) => {
    const at = keys.indexOf(m.nextDueDate.slice(0, 7));
    return (at + (Number(m.nextDueDate.slice(8)) - 0.5) / daysIn(m.nextDueDate.slice(0, 7))) / 12;
  };
  // Long-overdue machines sit further left; the square root keeps recent ones apart.
  const late = (m) => Math.min(0.9, Math.max(0.1, 0.92 - 0.84 * Math.sqrt(Math.min(-m.daysLeft, 730) / 730)));

  let groups = [];
  const points = () => {
    groups = [];
    $$('[data-lane]', el).forEach((lane) => {
      const [side, key] = lane.dataset.lane.split(':');
      const own = machines.filter((m) => m.modality === key && (side === 'over') === (m.dueStatus === 'OVERDUE'));
      const found = cluster(own.map((machine) => ({ machine, x: side === 'over' ? late(machine) : position(machine) })), lane.clientWidth);
      lane.innerHTML = found.map((g) => {
        const [m] = g.machines;
        const many = g.machines.length > 1;
        const href = many ? (side === 'over' ? 'due?tab=OVERDUE' : `due?month=${m.nextDueDate.slice(0, 7)}`) : m.id;
        groups.push(g);
        return `<a class="hz-dot ${TONE[m.dueStatus]}${many ? ' many' : ''}" data-dot="${groups.length - 1}" href="#equipment-register/${href}" aria-label="${many ? plural(g.machines.length, 'machine') + ' from ' : esc(m.serialNo) + ' at ' + esc(m.clientName) + ' due '}${fmtDate(m.nextDueDate)}">${many ? g.machines.length : ''}</a>`;
      }).join('');
    });
    $$('[data-dot]', el).forEach((dot, i) => {
      dot.style.left = `${(groups[i].x * 100).toFixed(2)}%`;
      dot.style.setProperty('--i', Math.min(i, 24));
    });
  };
  points();
  const line = $('.hz-today', el);
  line.style.left = `${(((keys.indexOf(now.slice(0, 7)) + (Number(now.slice(8)) - 0.5) / daysIn(now.slice(0, 7))) / 12) * 100).toFixed(2)}%`;

  // Points are regrouped when the page gets wider or narrower.
  let width = $('.hz-track', el).clientWidth;
  const watch = new ResizeObserver(() => {
    if (!el.isConnected) { watch.disconnect(); return; }
    const next = $('.hz-track', el).clientWidth;
    if (Math.abs(next - width) > 8) { width = next; points(); }
  });
  watch.observe($('.hz-track', el));

  hoverCards(el, '[data-dot], [data-month]', (trigger) => {
    if (trigger.dataset.dot !== undefined) {
      const g = groups[Number(trigger.dataset.dot)];
      if (g.machines.length === 1) return machineCard(g.machines[0]);
      const [first] = g.machines;
      const last = g.machines[g.machines.length - 1];
      const span = first.nextDueDate === last.nextDueDate ? fmtDate(first.nextDueDate) : `${fmtDate(first.nextDueDate)} to ${fmtDate(last.nextDueDate)}`;
      return listCard(MODALITIES[first.modality], `${plural(g.machines.length, 'machine')} · ${span}`, g.machines, g.machines.length);
    }
    const key = trigger.dataset.month;
    if (key === 'OVERDUE') return listCard('Overdue', plural(months.overdue, 'machine'), overdue, months.overdue);
    const count = months.months.find((m) => m.month === key).count;
    return listCard(FULL_MONTH.format(utc(key)), `${plural(count, 'machine')} due`, machines.filter((m) => m.dueStatus !== 'OVERDUE' && m.nextDueDate.startsWith(key)), count);
  });
}

/** Share of machines per QA state as one ring, with the next deadline beside it. */
export function drawPulse(el, months, machines) {
  const parts = [['valid', 'Valid', '#5fae8a', ''], ['dueSoon', 'Due soon', '#d9ae5c', 'DUE_SOON'], ['overdue', 'Overdue', '#d08a82', 'OVERDUE'], ['noQa', 'No QA on record', '#c3c8d0', 'NO_QA']];
  const total = parts.reduce((n, [k]) => n + months[k], 0);
  const percent = total ? Math.round(100 * (months.valid + months.dueSoon) / total) : 0;
  let start = 0;
  const arcs = parts.map(([k, l, colour]) => {
    const size = total ? 100 * months[k] / total : 0;
    const arc = size ? `<circle cx="60" cy="60" r="48" fill="none" stroke="${colour}" stroke-width="11" pathLength="100" stroke-dasharray="${Math.max(0.5, size - 1.2)} 100" stroke-dashoffset="${-start}" transform="rotate(-90 60 60)"><title>${l}: ${months[k]}</title></circle>` : '';
    start += size;
    return arc;
  }).join('');
  const next = machines.find((m) => m.dueStatus !== 'OVERDUE');
  el.innerHTML = `<div class="pulse"><svg class="pulse-ring" viewBox="0 0 120 120" role="img" aria-label="${percent}% of machines have valid QA"><circle cx="60" cy="60" r="48" fill="none" stroke="#f2f3f5" stroke-width="11"/>${arcs}<text x="60" y="62" text-anchor="middle" class="big">${percent}%</text><text x="60" y="79" text-anchor="middle">in date</text></svg>
    <div class="pulse-keys">${parts.map(([k, l, colour, tab]) => `<${tab ? `a href="#equipment-register/due?tab=${tab}"` : 'span'} class="key"><svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.500" fill="${colour}"/></svg><b data-count="${months[k]}">${months[k]}</b><em>${l}</em></${tab ? 'a' : 'span'}>`).join('')}</div>
    <div class="pulse-next">${next ? `<small>Next deadline</small><a href="#equipment-register/${next.id}">${bigDate(next.nextDueDate)}<div><b>${esc(next.serialNo)} · ${esc(MODALITIES[next.modality])}</b><span>${esc(next.clientName)}</span>${dueBadge(next)}</div></a>` : `<small>Next deadline</small>${badge('Nothing due in 12 months', 'green')}`}</div></div>`;
}
