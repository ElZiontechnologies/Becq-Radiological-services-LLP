/* What a QR code opens: one calm card with the latest saved details, made for a phone. */
import {
  $, AERB, CLIENT_TYPES, EQUIPMENT_STATUS, HEALTH, MODALITIES, badge, can, dueBadge, empty, esc, facts, fmtDate, get, hasPage, icon, modality, plural, query,
  statusBadge
} from '../core.js';
import { DUE_TONE, HEALTH_TONE, addressOf, countsOf, dueIn, healthOf, isOpen, joined, makeModel, nabhOf, primaryContact, rsoOf } from '../domain.js';
import { load, qaLink } from './shared.js';

const VERDICT = { OVERDUE: 'QA overdue', DUE_SOON: 'QA due soon', VALID: 'QA valid', NO_QA: 'No QA on record', HIDDEN: 'Decommissioned' };
const VERDICT_ICON = { OVERDUE: 'alert', DUE_SOON: 'clock', VALID: 'check', NO_QA: 'alert', HIDDEN: 'close' };

const hero = (tone, iconName, title, text) => `<div class="scan-hero ${tone}">${icon(iconName)}<div><b>${esc(title)}</b><span>${esc(text)}</span></div></div>`;
const row = (href, title, text, end = icon('arrow')) => `<a class="scan-client" href="${href}"><b>${esc(title)}</b><span>${esc(text)}</span>${end}</a>`;

/** Draws what `content()` answers, with its buttons and a Refresh that reads everything again. */
function scanPage(box, content) {
  const draw = async () => {
    const { body, actions } = await content();
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date());
    box.innerHTML = `<div class="scan">${body}<div class="scan-actions">${actions}</div><p class="scan-live"><i></i>Live details, read ${time} · <button type="button" data-again>Refresh</button></p></div>`;
    $('[data-again]', box).addEventListener('click', () => load(box, draw));
  };
  return load(box, draw);
}

function verdictText(m) {
  if (m.dueStatus === 'HIDDEN') return `On ${fmtDate(m.decommissionedOn)}`;
  return m.nextDueDate ? `Next due ${fmtDate(m.nextDueDate)} · ${dueIn(m)}` : 'Never tested in this app';
}

export const machineScanPage = (box, id) => scanPage(box, async () => {
  const path = `/api/equipment/${encodeURIComponent(id)}`;
  const [m, history] = await Promise.all([get(path), get(path + '/history')]);
  const last = history.tests.find((t) => t.itemStatus === 'REPORT_ISSUED');
  const requestable = !m.openRequestId && m.status !== 'DECOMMISSIONED' && m.clientActive && can.editRequests();
  return {
    body: hero(DUE_TONE[m.dueStatus], VERDICT_ICON[m.dueStatus], VERDICT[m.dueStatus], verdictText(m)) +
      `<h2>${modality(m.modality)}</h2><p class="sub">${esc(joined([makeModel(m), `S/N ${m.serialNo}`]))}</p>` +
      row(`#client-dashboard/${m.clientId}`, m.clientName, joined([m.room, m.clientCity])) +
      facts([['Last QA', fmtDate(m.lastQaDate)], ['QA every', plural(m.qaFrequencyMonths, 'month')], ['Last report (ULR)', last && `${last.ulrNo} · ${fmtDate(last.reportDate)}`], ['Status', EQUIPMENT_STATUS[m.status]],
        ['AERB status', AERB[m.aerbStatus]], ['Licence / registration', m.licenceRegNo], ['AERB equipment ID', m.aerbEquipmentId], ['Client eLORA ID', m.eloraInstituteId],
        ['Tube serial', m.tubeSerial], ['Max kVp / mA', m.maxKvp || m.maxMa ? `${m.maxKvp ?? '–'} / ${m.maxMa ?? '–'}` : null]]) +
      (m.openRequestId ? row(`#service/${m.openRequestId}`, m.openRequest, 'Open service request') : ''),
    actions: (!hasPage('qa-reports') || m.status === 'DECOMMISSIONED' ? '' : `<a class="btn pri" href="${qaLink(m)}">Start QA</a>`) +
      (requestable ? `<a class="btn" href="#service/new?client=${m.clientId}&equipment=${m.id}">New request</a>` : '') +
      `<a class="btn" href="#equipment-register/${m.id}">Full page</a>`
  };
});

export const clientScanPage = (box, id) => scanPage(box, async () => {
  const [c, equipment, requests] = await Promise.all([get(`/api/clients/${encodeURIComponent(id)}`), get('/api/equipment' + query({ clientId: id })), get('/api/requests' + query({ clientId: id }))]);
  const health = healthOf(c.cards);
  const primary = primaryContact(c);
  const open = requests.items.filter(isOpen);
  const machines = equipment.items.filter((m) => m.status !== 'DECOMMISSIONED');
  return {
    body: hero(HEALTH_TONE[health], health === 'GREEN' ? 'check' : 'alert', HEALTH[health], countsOf(c.cards, plural(c.cards.equipment, 'machine'))) +
      `<h2>${esc(c.name)}</h2><p class="sub">${esc(c.clientCode)} · ${esc(CLIENT_TYPES[c.type])}${c.active ? '' : ' · ' + badge('Inactive')}</p>` +
      facts([['Contact', primary && joined([primary.name, primary.designation])], ['Contact mobile', primary && primary.phone], ['Registered mobile no.', c.phone], ['Registered email ID', c.email], ['GSTIN', c.gstin], ['eLORA ID', c.eloraInstituteId],
        ['RSO', rsoOf(c)], ['NABH', nabhOf(c)], ['Address', addressOf(c)]]) +
      `<h3>Machines</h3>${machines.map((m) => row(`#equipment-register/${m.id}/scan`, MODALITIES[m.modality], joined([m.serialNo, m.nextDueDate && `due ${fmtDate(m.nextDueDate)}`]), dueBadge(m))).join('') || empty('No machines yet')}` +
      (open.length ? `<h3>Open requests</h3>${open.map((r) => row(`#service/${r.id}`, r.requestNo, r.visitDate ? `Visit ${fmtDate(r.visitDate)}` : 'No visit booked', statusBadge(r.status))).join('')}` : ''),
    actions: `<a class="btn" href="#client-dashboard/${c.id}">Full page</a>`
  };
});
