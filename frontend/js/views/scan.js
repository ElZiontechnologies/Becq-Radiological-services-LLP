/* What a QR code opens: one calm card with the latest saved details, made for a phone. */
import {
  $, AERB, CLIENT_TYPES, EQUIPMENT_STATUS, HEALTH, MODALITIES, NABH, badge, can, dueBadge, empty, esc, facts, fmtDate, get, icon,
  modality, plural, query, statusBadge
} from '../core.js';
import { load } from './shared.js';

const TONE = { OVERDUE: 'red', DUE_SOON: 'amber', VALID: 'green', NO_QA: 'grey', HIDDEN: 'grey' };
const VERDICT = { OVERDUE: 'QA overdue', DUE_SOON: 'QA due soon', VALID: 'QA valid', NO_QA: 'No QA on record', HIDDEN: 'Decommissioned' };
const VERDICT_ICON = { OVERDUE: 'alert', DUE_SOON: 'clock', VALID: 'check', NO_QA: 'alert', HIDDEN: 'close' };

const live = () => `<p class="scan-live"><i></i>Live details, read ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date())} · <button type="button" data-again>Refresh</button></p>`;

function finish(box, again) {
  $('[data-again]', box).addEventListener('click', again);
}

export function machineScanPage(box, id) {
  const draw = async () => {
    const key = encodeURIComponent(id);
    const [m, history] = await Promise.all([get(`/api/equipment/${key}`), get(`/api/equipment/${key}/history`)]);
    const last = history.tests.find((t) => t.itemStatus === 'REPORT_ISSUED');
    box.innerHTML = `<div class="scan"><div class="scan-hero ${TONE[m.dueStatus]}">${icon(VERDICT_ICON[m.dueStatus])}<div><b>${VERDICT[m.dueStatus]}</b><span>${m.dueStatus === 'HIDDEN' ? `On ${fmtDate(m.decommissionedOn)}` : m.nextDueDate ? `Next due ${fmtDate(m.nextDueDate)} · ${m.daysLeft < 0 ? plural(-m.daysLeft, 'day') + ' ago' : m.daysLeft === 0 ? 'today' : 'in ' + plural(m.daysLeft, 'day')}` : 'Never tested in this app'}</span></div></div>
      <h2>${modality(m.modality)}</h2><p class="sub">${esc([m.make, m.model].filter(Boolean).join(' '))}${m.make || m.model ? ' · ' : ''}S/N ${esc(m.serialNo)}</p>
      <a class="scan-client" href="#client-dashboard/${m.clientId}"><b>${esc(m.clientName)}</b><span>${esc([m.room, m.clientCity].filter(Boolean).join(' · '))}</span>${icon('arrow')}</a>
      ${facts([['Last QA', fmtDate(m.lastQaDate)], ['QA every', plural(m.qaFrequencyMonths, 'month')], ['Last report (ULR)', last && `${last.ulrNo} · ${fmtDate(last.reportDate)}`], ['Status', EQUIPMENT_STATUS[m.status]],
        ['AERB status', AERB[m.aerbStatus]], ['Licence / registration', m.licenceRegNo], ['AERB equipment ID', m.aerbEquipmentId], ['Client eLORA ID', m.eloraInstituteId],
        ['Tube serial', m.tubeSerial], ['Max kVp / mA', m.maxKvp || m.maxMa ? `${m.maxKvp ?? '–'} / ${m.maxMa ?? '–'}` : null]])}
      ${m.openRequestId ? `<a class="scan-client" href="#service/${m.openRequestId}"><b>${esc(m.openRequest)}</b><span>Open service request</span>${icon('arrow')}</a>` : ''}
      <div class="scan-actions">${m.status === 'DECOMMISSIONED' ? '' : `<a class="btn pri" href="#qa-reports/new${query({ equipment: m.id, modality: m.modality })}">Start QA</a>`}
        ${!m.openRequestId && m.status !== 'DECOMMISSIONED' && m.clientActive && can.editRequests() ? `<a class="btn" href="#service/new?client=${m.clientId}&equipment=${m.id}">New request</a>` : ''}<a class="btn" href="#equipment-register/${m.id}">Full page</a></div>${live()}</div>`;
    finish(box, () => load(box, draw));
  };
  return load(box, draw);
}

export function clientScanPage(box, id) {
  const draw = async () => {
    const key = encodeURIComponent(id);
    const [c, { items }, requests] = await Promise.all([get(`/api/clients/${key}`), get('/api/equipment' + query({ clientId: id })), get('/api/requests' + query({ clientId: id }))]);
    const k = c.cards;
    const health = !k.equipment ? 'NONE' : k.overdue ? 'RED' : k.dueSoon || k.noQa ? 'AMBER' : 'GREEN';
    const tone = { RED: 'red', AMBER: 'amber', GREEN: 'green', NONE: 'grey' }[health];
    const primary = c.contacts.find((p) => p.isPrimary);
    const open = requests.items.filter((r) => ['NEW', 'SCHEDULED', 'IN_PROGRESS'].includes(r.status));
    const machines = items.filter((m) => m.status !== 'DECOMMISSIONED');
    box.innerHTML = `<div class="scan"><div class="scan-hero ${tone}">${icon(health === 'GREEN' ? 'check' : 'alert')}<div><b>${esc(HEALTH[health])}</b><span>${plural(k.equipment, 'machine')}${k.overdue ? ` · ${k.overdue} overdue` : ''}${k.dueSoon ? ` · ${k.dueSoon} due soon` : ''}${k.noQa ? ` · ${k.noQa} without QA` : ''}</span></div></div>
      <h2>${esc(c.name)}</h2><p class="sub">${esc(c.clientCode)} · ${esc(CLIENT_TYPES[c.type])}${c.active ? '' : ' · ' + badge('Inactive')}</p>
      ${facts([['Contact', primary && [primary.name, primary.designation].filter(Boolean).join(' · ')], ['Phone', (primary && primary.phone) || c.phone], ['GSTIN', c.gstin], ['eLORA ID', c.eloraInstituteId],
        ['RSO', [c.rsoName, c.rsoApprovalNo].filter(Boolean).join(' · ')], ['NABH', c.nabhStatus === 'ACCREDITED' ? `${c.nabhNo} · until ${fmtDate(c.nabhValidUntil)}` : NABH[c.nabhStatus]],
        ['Address', [c.address, c.city, c.state, c.pin].filter(Boolean).join(', ')]])}
      <h3>Machines</h3>${machines.length ? machines.map((m) => `<a class="scan-client" href="#equipment-register/${m.id}/scan"><b>${esc(MODALITIES[m.modality])}</b><span>${esc(m.serialNo)}${m.nextDueDate ? ` · due ${fmtDate(m.nextDueDate)}` : ''}</span>${dueBadge(m)}</a>`).join('') : empty('No machines yet')}
      ${open.length ? `<h3>Open requests</h3>${open.map((r) => `<a class="scan-client" href="#service/${r.id}"><b>${esc(r.requestNo)}</b><span>${r.visitDate ? `Visit ${fmtDate(r.visitDate)}` : 'No visit booked'}</span>${statusBadge(r.status)}</a>`).join('')}` : ''}
      <div class="scan-actions"><a class="btn" href="#client-dashboard/${c.id}">Full page</a></div>${live()}</div>`;
    finish(box, () => load(box, draw));
  };
  return load(box, draw);
}
