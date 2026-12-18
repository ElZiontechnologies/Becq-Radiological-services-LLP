/* How clients, machines and requests are described. Written once, so every page says the same thing. */
import { NABH, badge, esc, fmtDate } from './core.js';

const OPEN_STATUSES = ['NEW', 'SCHEDULED', 'IN_PROGRESS'];
export const HEALTH_TONE = { RED: 'red', AMBER: 'amber', GREEN: 'green', NONE: 'grey' };

export const isOpen = (request) => OPEN_STATUSES.includes(request.status);
export const needsQa = (machine) => ['FAILED', 'OVERDUE', 'DUE_SOON', 'NO_QA'].includes(machine.dueStatus);
export const joined = (parts, separator = ' · ') => parts.filter(Boolean).join(separator);
/** A phone number that dials and a mail address that opens the mail app; a dash when there is none. */
export const telLink = (phone) => phone ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a>` : '–';
export const mailLink = (email) => email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : '–';

/* ---------- Machines ---------- */
export const makeModel = (m) => joined([m.make, m.model], ' ');

/* ---------- Clients ---------- */
export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
export const primaryContact = (c) => c.contacts.find((k) => k.isPrimary);
export const addressOf = (c) => joined([c.address, c.city, c.district !== c.city && c.district, c.state, c.pin], ', ');
export const rsoOf = (c) => joined([c.rsoName, c.rsoApprovalNo]);
export const nabhOf = (c) => c.nabhStatus === 'ACCREDITED' ? `Accredited · ${c.nabhNo} · until ${fmtDate(c.nabhValidUntil)}` : NABH[c.nabhStatus];
export const clientLink = (row) => `<a href="#client-dashboard/${row.clientId}" data-client-id="${row.clientId}">${esc(row.clientName)}</a>`;
/** The same hospital, opened inside the Equipment Register (its details and machines). */
export const hospitalLink = (row) => `<a href="#equipment-register/hospital/${row.clientId}">${esc(row.clientName)}</a>`;

/** RED any overdue or failed, AMBER any due soon or untested: the same rule as the client list's SQL. */
export function healthOf({ equipment, failed, overdue, dueSoon, noQa }) {
  if (!equipment) return 'NONE';
  if (failed || overdue) return 'RED';
  return dueSoon || noQa ? 'AMBER' : 'GREEN';
}

/** "5 machines · 1 overdue · 2 due soon". */
export const countsOf = (k, word) => joined([word, k.failed && `${k.failed} failed`, k.overdue && `${k.overdue} overdue`, k.dueSoon && `${k.dueSoon} due soon`, k.noQa && `${k.noQa} without QA`]);

/* ---------- Requests ---------- */
export const urgentBadge = (r) => r.priority === 'URGENT' ? badge('Urgent', 'red') : '';
