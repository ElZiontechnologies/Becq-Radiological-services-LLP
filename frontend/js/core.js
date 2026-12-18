/* Helpers shared by the app shell and the CRM pages. */
import { blockOf, pageWindow } from './pages.js';
import { indianDay } from './dmy.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- API ---------- */
const readCookie = (name) => {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : '';
};

export async function csrfToken() {
  let token = readCookie('XSRF-TOKEN');
  if (!token) {
    const res = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (res.ok) token = (await res.json()).token;
  }
  return token;
}

export async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-XSRF-TOKEN'] = await csrfToken();
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    keepalive,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty body */ }
  return { ok: res.ok, status: res.status, data };
}

/** A refused or failed request. `field` names the form field to mark, when the server says which. */
export class ApiError extends Error {
  constructor(status, data) {
    super((data && data.error) || (status === 403 ? 'Your role is not allowed to do this' : 'Something went wrong. Try again.'));
    this.status = status;
    this.field = data && data.field;
  }
}

let sessionEnded = () => {};
export const onSessionEnded = (fn) => { sessionEnded = fn; };

/**
 * Pages that are built, filled in by app.js. A button that opens another module's page, such as Start QA, shows only
 * once that page is built, so it never leads to a Coming soon page.
 */
const pages = new Set();
export const addPages = (keys) => keys.forEach((key) => pages.add(key));
export const hasPage = (key) => pages.has(key);


/** Like api(), but returns the data and throws ApiError. Sends the user to sign in when the session has ended. */
async function call(path, options) {
  let r;
  try {
    r = await api(path, options);
  } catch (_) {
    throw new ApiError(0, { error: "Can't reach the server. Check your connection and try again." });
  }
  if (r.status === 401) sessionEnded();
  // Anything saved under /api/clients (a folder, a client, an import) may change the folder list: ask again next time.
  if (options && options.method && options.method !== 'GET' && path.startsWith('/api/clients')) forgetFolders();
  if (!r.ok) throw new ApiError(r.status, r.data);
  return r.data;
}

export const get = (path) => call(path);
export const post = (path, body, options = {}) => call(path, { method: 'POST', body, ...options });
export const put = (path, body) => call(path, { method: 'PUT', body });
export const del = (path) => call(path, { method: 'DELETE' });
export const patch = (path, body) => call(path, { method: 'PATCH', body });

/** Builds "?a=1&b=2" from the values that are set. */
export function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, v);
  const s = q.toString();
  return s ? '?' + s : '';
}

/* ---------- Who may do what (the server checks again) ---------- */
let user = null;
export const setUser = (u) => { user = u; forgetFolders(); };
/** The signed-in user's permissions (module → actions), from /api/settings/me. */
let permissions = {};
export const setPermissions = (p) => { permissions = p || {}; };
/** True when the permissions allow the action on at least one of the modules, as the server checks it. */
const may = (modules, action) => modules.some((m) => (permissions[m] || []).includes(action));
const hasRole = (...roles) => !!user && roles.includes(user.role);
// The modules that may change each kind of record: the same as ModuleAccessInterceptor on the server.
const CLIENTS = ['client-dashboard', 'equipment-register', 'service', 'scheduler', 'accounts'];
const MACHINES = ['equipment-register', 'client-dashboard', 'service', 'scheduler'];
const REQUESTS = ['service', 'scheduler', 'client-dashboard', 'equipment-register', 'accounts'];
/** A button shows when the role does this work and its permissions allow the action: CREATE, UPDATE or DELETE. */
export const can = {
  editClients: (action = 'UPDATE') => hasRole('ADMIN', 'ACCOUNTS') && may(CLIENTS, action),
  editEquipment: (action = 'UPDATE') => hasRole('ADMIN', 'ENGINEER') && may(MACHINES, action),
  editRequests: (action = 'UPDATE') => hasRole('ADMIN', 'ACCOUNTS') && may(REQUESTS, action),
  newSrf: () => hasRole('ADMIN', 'ACCOUNTS') && may(['srf'], 'CREATE'),
  openReports: () => may(['qa', 'reports'], 'VIEW'),
  // Notes and "Not tested", which the engineers on site do too.
  workRequests: () => hasRole('ADMIN', 'ACCOUNTS', 'ENGINEER') && may(REQUESTS, 'UPDATE'),
  exportClients: () => hasRole('ADMIN', 'ACCOUNTS') && may(CLIENTS, 'EXPORT'),
  // Calls, meetings, notes and follow-ups on a hospital's timeline.
  logActivity: () => hasRole('ADMIN', 'ACCOUNTS', 'ENGINEER') && may(CLIENTS, 'UPDATE')
};

/* ---------- Words ---------- */
export const CLIENT_TYPES = { HOSPITAL: 'Hospital', DIAGNOSTIC_CENTRE: 'Diagnostic centre', DENTAL_CLINIC: 'Dental clinic', LAB: 'Lab', OTHER: 'Other' };
/** The folders asked for lately: pages that only need their names (the Folder filters, the client form) reuse them. */
let folderCache = null;
const FOLDERS_KEPT_MS = 5 * 60 * 1000;
let folderChanges = 0;
function forgetFolders() { folderCache = null; folderChanges += 1; }

/**
 * Adds the office's own folders to the client types, so their names show everywhere; answers the folders.
 * The answer is kept for five minutes, and dropped when anything under /api/clients is saved or someone signs in or out.
 * The Client Dashboard asks `fresh`, because it shows how many clients each folder holds.
 */
export async function loadFolders({ fresh = false } = {}) {
  if (!fresh && folderCache && Date.now() - folderCache.at < FOLDERS_KEPT_MS) return folderCache.folders;
  const asked = folderChanges;
  let folders;
  try {
    folders = await get('/api/clients/folders');
  } catch (_) {
    return []; // not kept: the next page asks again
  }
  // A deleted folder is no longer offered as a type.
  if (folders.length) Object.keys(CLIENT_TYPES).filter((code) => !folders.some((f) => f.code === code)).forEach((code) => delete CLIENT_TYPES[code]);
  folders.forEach((f) => { CLIENT_TYPES[f.code] = f.name; });
  // Kept only if nothing was saved while the answer was on its way.
  if (asked === folderChanges) folderCache = { folders, at: Date.now() };
  return folders;
}
export const HEALTH = { RED: 'Overdue', AMBER: 'Needs attention', GREEN: 'All valid', NONE: 'No machines' };
export const NABH = { NOT_ACCREDITED: 'Not accredited', ACCREDITED: 'Accredited', APPLIED: 'Applied' };
export const MODALITIES = {
  FIXED_RADIOGRAPHY: 'Fixed radiography', MOBILE_PORTABLE_RADIOGRAPHY: 'Mobile / portable radiography', C_ARM: 'C-Arm',
  CATH_LAB: 'Cath lab', MAMMOGRAPHY: 'Mammography', IOPA: 'IOPA (intra-oral)', OPG: 'OPG', CBCT: 'CBCT', BMD: 'BMD (DEXA)'
};
export const AERB = { REGISTRATION: 'Registration', LICENCE: 'Licence', APPLIED: 'Applied', NOT_YET_APPLIED: 'Not yet applied' };
export const EQUIPMENT_STATUS = { IN_SERVICE: 'In service', UNDER_REPAIR: 'Under repair', DECOMMISSIONED: 'Decommissioned' };
export const REQUEST_STATUS = { NEW: 'New', SCHEDULED: 'Scheduled', IN_PROGRESS: 'In progress', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };
export const SERVICE_TYPES = { QA_TEST: 'QA test', RADIATION_SURVEY: 'Radiation survey', OTHER: 'Other' };
export const ITEM_STATUS = { PENDING: 'Pending', IN_PROGRESS: 'In progress', REPORT_ISSUED: 'Report issued', NOT_TESTED: 'Not tested' };

/** GST state codes; the same list as IndianStates.java. */
export const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
};

/* ---------- Dates ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today in India as YYYY-MM-DD, the same day the server uses. */
export const today = () => dayOf(Date.now());

/** "2026-11-22" -> "22 Nov 2026". */
export function fmtDate(iso) {
  if (!iso) return '–';
  const [y, m, d] = indianDay(iso).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2027-01" -> "Jan 2027". */
export const fmtMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };

/** A point in time, shown as the Indian date and time. */
export const fmtTime = (instant) => instant
  ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(instant))
  : '–';

/** The Indian date of a point in time, as YYYY-MM-DD. */
const dayOf = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
const fmtTimeDate = (instant) => fmtDate(dayOf(instant));

export function ago(instant) {
  const min = Math.floor((Date.now() - new Date(instant).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return plural(min, 'minute') + ' ago';
  if (min < 1440) return plural(Math.floor(min / 60), 'hour') + ' ago';
  if (min < 43200) return plural(Math.floor(min / 1440), 'day') + ' ago';
  return 'on ' + fmtTimeDate(instant);
}

const utc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86400000);

/** Last QA + months − 1 day, with short months clamped first: the same rule as DueCalculator.java. */
export function nextDue(lastQa, months) {
  if (!lastQa || !(months >= 1)) return null;
  const [y, m, d] = lastQa.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + Number(months), 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, lastDay) - 1));
  return due.toISOString().slice(0, 10);
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- Small pieces of HTML ---------- */
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.800-3.800"/>',
  print: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  spark: '<path d="M12 3l1.900 5.600L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900z"/><path d="M19 16v4M17 18h4"/>',
  shield: '<path d="M12 3 5 6v5c0 4.500 3 8 7 10 4-2 7-5.500 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="M16 4l4 4L9 19l-5 1 1-5zM14 6l4 4"/>',
  delete: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4.500M12 16h.01"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folder: '<path d="M3.5 7.500a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  cards: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  board: '<rect x="3.5" y="4" width="5" height="16" rx="1.5"/><rect x="9.5" y="4" width="5" height="11" rx="1.5"/><rect x="15.5" y="4" width="5" height="13.5" rx="1.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>'
};
export const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
export const badge = (text, tone = 'grey', iconName = '') => `<span class="badge ${tone}">${iconName ? icon(iconName) : ''}${esc(text)}</span>`;
export const stuckBadge = () => badge('Delayed', 'red', 'clock');
export const searchBox = (placeholder, value = '') => `<div class="grow">${icon('search')}<input type="search" data-search placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" value="${esc(value)}"></div>`;

export function dueBadge(row) {
  const days = row.daysLeft;
  switch (row.dueStatus) {
    case 'OVERDUE': return badge(`Overdue ${plural(-days, 'day')}`, 'red');
    case 'DUE_SOON': return badge(days === 0 ? 'Due today' : `Due in ${plural(days, 'day')}`, 'amber');
    case 'VALID': return badge('Valid', 'green');
    case 'NO_QA': return badge('No QA on record');
    case 'FAILED': return badge('QA failed', 'red');
    default: return badge('Decommissioned');
  }
}

const STATUS_TONE = { NEW: 'blue', SCHEDULED: 'violet', IN_PROGRESS: 'amber', COMPLETED: 'green', CANCELLED: 'grey', PENDING: 'grey', REPORT_ISSUED: 'green', NOT_TESTED: 'grey' };
export const statusBadge = (s) => badge(REQUEST_STATUS[s] || s, STATUS_TONE[s]);
export const itemBadge = (s) => badge(ITEM_STATUS[s] || s, STATUS_TONE[s]);

const svg = (paths) => `<svg class="mi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const MODALITY_ICON = {
  FIXED_RADIOGRAPHY: '<path d="M12 2v5M8 7h8l1 4H7z"/><path d="M4 20h16M6 20v-4h12v4"/>',
  MOBILE_PORTABLE_RADIOGRAPHY: '<path d="M6 17V4h9M15 4v5M12 9h6"/><path d="M3 17h13"/><circle cx="6" cy="20" r="1.6"/><circle cx="14" cy="20" r="1.6"/>',
  C_ARM: '<path d="M17 4a8.5 8.5 0 1 0 0 16"/><path d="M15 2.5h5v3h-5zM15 18.5h5v3h-5z"/>',
  CATH_LAB: '<path d="M12 20s-7-4.4-7-9.5A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.5C19 15.6 12 20 12 20z"/><path d="M8 12h2l1.5-2.5L13.5 14l1-2H17"/>',
  MAMMOGRAPHY: '<path d="M6 3v18M6 5h11v4H6M6 14h11M6 18h11"/><path d="M9 9c0 3 8 3 8 0"/>',
  IOPA: '<path d="M12 5c-2-1.5-6-1.5-6 3 0 4 1.6 4 2 8 .2 2 .6 4 1.6 4 1.4 0 1-5 2.4-5s1 5 2.4 5c1 0 1.400-2 1.600-4 .4-4 2-4 2-8 0-4.500-4-4.500-6-3z"/>',
  OPG: '<path d="M3 9c2 9 16 9 18 0"/><path d="M6 9c2 5 10 5 12 0M9 12.500v3M12 13v3M15 12.500v3"/>',
  CBCT: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4.500 2.500v5L12 17l-4.500-2.500v-5zM12 12l4.500-2.500M12 12v5M12 12 7.500 9.500"/>',
  BMD: '<path d="M7 4a2.300 2.300 0 0 0-2 4 2.300 2.300 0 0 0 3 2l6 6a2.300 2.300 0 0 0 4 2 2.300 2.300 0 0 0 2-4 2.300 2.300 0 0 0-4 0l-6-6a2.300 2.300 0 0 0-3-4z"/>'
};
export const modality = (code) => `<span class="modality">${svg(MODALITY_ICON[code] || '')}<span>${esc(MODALITIES[code] || code)}</span></span>`;

export const options = (map, selected, blank) =>
  (blank === undefined ? '' : `<option value="">${esc(blank)}</option>`) +
  Object.entries(map).map(([v, l]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(l)}</option>`).join('');

/** One labelled form field. `input` is the control's HTML; server errors land in the .err under it. */
export const field = (name, label, input, { hint = '', wide = false, two = false, required = false } = {}) =>
  `<div class="f${wide ? ' wide' : two ? ' two' : ''}" data-field="${esc(name)}"><label for="f-${esc(name)}">${esc(label)}${required ? ' <i>*</i>' : ''}</label>${input}<div class="hint">${esc(hint)}</div><div class="err" role="alert"></div></div>`;
export const input = (name, value, attrs = '') => `<input id="f-${esc(name)}" name="${esc(name)}" value="${esc(value)}" ${attrs}>`;
export const select = (name, optionHtml, attrs = '') => `<select id="f-${esc(name)}" name="${esc(name)}" ${attrs}>${optionHtml}</select>`;
export const textarea = (name, value, attrs = '') => `<textarea id="f-${esc(name)}" name="${esc(name)}" ${attrs}>${esc(value)}</textarea>`;

export const empty = (text, action = '') => `<div class="empty"><p>${esc(text)}</p>${action}</div>`;
export const comingSoon = (module) => empty(`Coming soon · from the ${module} module`);
export const skeleton = (rows = 6) => `<div class="skeleton" aria-label="Loading">${'<div></div>'.repeat(rows)}</div>`;
/**
 * The page one level out from the open one: an edit or scan page to its record, a record or form to its list.
 * Empty on the menu's own pages (lists, the Dashboard and Compliance's sections): they have nowhere to go back to.
 */
function backHref(hash = location.hash) {
  const [key = 'dashboard', ...params] = hash.replace(/^#/, '').split('?')[0].split('/').filter(Boolean);
  if (!params.length || key === 'compliance') return '';
  if (params.length > 1 && ['edit', 'scan'].includes(params[1])) return `#${key}/${params[0]}`;
  return `#${key}`;
}
const backLink = () => {
  const href = backHref();
  return href ? `<a class="back-btn" href="${esc(href)}" aria-label="Back" title="Back">${icon('arrow')}</a>` : '';
};
export const pageHead = (title, actions = '', sub = '') =>
  `<div class="ph crm-ph"><div><h2>${backLink()}${title}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="actions">${actions}</div></div>`;
export const timeline = (items, time, html) => `<ol class="timeline">${items.map((e) => `<li><time>${time(e)}</time><span>${html(e)}</span></li>`).join('')}</ol>`;
export const warning = (text) => `<div class="note amber">${icon('alert')}${esc(text)}</div>`;

/** Rows a paged list shows on one page. */
export const PAGE_SIZE = 10;


/**
 * Page numbers in blocks of seven (1–7, 8–14 …) with the first and last page beside them and a '…' button for each
 * run skipped; '…' shows the block before or after without changing page (see pages.js). Previous / Next arrows at either end step one page;
 * no rows-per-page switch. Every number is rendered once, and '…' only hides and shows them, so the click handlers a
 * view puts on its page buttons keep working. Nothing for an empty list. `go` names the buttons' page attribute;
 * `count` adds "shown so far / total" at the right end.
 */
export function pager(r, { go = 'data-go', count = false } = {}) {
  if (!r.total) return '';
  const pages = Math.max(1, Math.ceil(r.total / r.pageSize));
  const page = Math.min(pages, Math.max(1, Number(r.page) || 1));
  const w = pageWindow(blockOf(page, pages), pages);
  const num = (n) => `<button type="button" class="pager-num${n === page ? ' on' : ''}" ${go}="${n}" data-pager-n="${n}"${n === page ? ' aria-current="page"' : ''}${pageShown(w, n, pages) ? '' : ' hidden'}>${n}</button>`;
  const gap = (side) => {
    const to = w[side];
    return `<button type="button" class="pager-gap" data-pager-gap="${side}"${to === null ? ' hidden' : ` data-pager-block="${to}" title="${gapTitle(to, pages)}"`}>…</button>`;
  };
  const numbers = [];
  for (let n = 1; n <= pages; n++) {
    if (n === pages && pages > 1) numbers.push(gap('after'));
    numbers.push(num(n));
    if (n === 1 && pages > 1) numbers.push(gap('before'));
  }
  // Arrows either side step one page back or on (greyed out at the ends). They carry the same page attribute as the
  // numbers, so each view's own page handler moves them; the new page's block of seven is then shown.
  const step = (to, label, off, cls) => `<button type="button" class="pager-step ${cls}" ${go}="${to}" aria-label="${label}" title="${label}"${off ? ' disabled' : ''}>${icon('arrow')}</button>`;
  const nav = `<nav class="pager-nav" aria-label="Pages" data-pager-pages="${pages}">${step(page - 1, 'Previous page', page <= 1, 'prev')}${numbers.join('')}${step(page + 1, 'Next page', page >= pages, 'next')}</nav>`;
  const first = (r.page - 1) * r.pageSize + 1;
  const last = Math.min(r.total, r.page * r.pageSize);
  const shown = count ? `<span class="pager-count" title="${first}–${last} of ${r.total}">${last}/${r.total}</span>` : '';
  return `<div class="pager">${nav}${shown}</div>`;
}
const pageShown = (w, n, pages) => n === 1 || n === pages || (n >= w.start && n <= w.end);
const gapTitle = (block, pages) => {
  const w = pageWindow(block, pages);
  return `Show pages ${w.start}–${w.end}`;
};
/** A '…' in any pager: show the block it leads to. The page itself does not change, so nothing is fetched. */
function showPageBlock(nav, block) {
  const pages = Number(nav.dataset.pagerPages);
  if (!pages) return;
  const w = pageWindow(block, pages);
  nav.querySelectorAll('[data-pager-n]').forEach((b) => { b.hidden = !pageShown(w, Number(b.dataset.pagerN), pages); });
  nav.querySelectorAll('[data-pager-gap]').forEach((g) => {
    const to = w[g.dataset.pagerGap];
    g.hidden = to === null;
    if (to === null) { g.removeAttribute('data-pager-block'); g.removeAttribute('title'); }
    else { g.dataset.pagerBlock = String(to); g.title = gapTitle(to, pages); }
  });
}
// Once per page, even if this module is loaded twice (a hot reload): two listeners would each step a block.
if (typeof document !== 'undefined' && !document.documentElement.hasAttribute('data-pager-wired')) {
  document.documentElement.setAttribute('data-pager-wired', '');
  document.addEventListener('click', (e) => {
    const g = e.target instanceof Element ? e.target.closest('.pager-gap[data-pager-block]') : null;
    const nav = g?.closest('.pager-nav[data-pager-pages]');
    if (!nav) return;
    e.preventDefault();
    const side = g.dataset.pagerGap;
    showPageBlock(nav, Number(g.dataset.pagerBlock));
    const again = nav.querySelector(`[data-pager-gap="${side}"]:not([hidden])`);
    (again || nav.querySelector('[data-pager-n]:not([hidden])'))?.focus({ preventScroll: true });
  });
}
export const facts = (rows) => `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v === null || v === undefined || v === '' ? '–' : esc(v)}</dd></div>`).join('')}</dl>`;

/** Form values as an object: trimmed, blank as null. */
export function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled && el.dataset.send !== 'always') continue;
    if (el.type === 'checkbox' || el.type === 'radio') continue;
    out[el.name] = el.value.trim() === '' ? null : el.value.trim();
  }
  return out;
}

/** Shows a refused save under its field, or as a toast when no field is named. */
function showError(error, form) {
  if (form) $$('.err', form).forEach((e) => { e.textContent = ''; });
  const box = form && error.field && $(`[data-field="${CSS.escape(error.field)}"]`, form);
  if (box) {
    // Seen without an error for a moment, so the field shakes again when the same error comes back.
    void box.offsetWidth;
    $('.err', box).textContent = error.message;
    const control = $('input, select, textarea', box);
    if (control) control.focus();
    else box.scrollIntoView({ block: 'center' });
  } else {
    toast(error.message, 'bad');
  }
}

/** Runs a save with the button disabled, and shows what went wrong. Returns true when it worked. */
export async function busy(button, work, form) {
  // The spinner only shows when the save is slow enough to notice.
  const slow = setTimeout(() => button && button.classList.add('working'), 250);
  if (button) button.disabled = true;
  try {
    await work();
    return true;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    showError(error, form);
    return false;
  } finally {
    clearTimeout(slow);
    if (button) { button.disabled = false; button.classList.remove('working'); }
  }
}

/** Runs `work` when anything matching `selector` in `root` is clicked. Buttons a role does not have are simply not there. */
export const onClick = (root, selector, work) => $$(selector, root).forEach((el) => el.addEventListener('click', () => work(el)));

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

/* ---------- Motion ---------- */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Writes the chosen date in words next to its label. The browser shows 05/11 or 11/05 depending on its language,
 * and a swapped day and month would put a QA date months off.
 */
function readDates(root) {
  $$('.f input[type=date]', root).forEach((el) => {
    const label = $('label', el.closest('.f'));
    if (el.value) label.dataset.read = fmtDate(el.value);
    else delete label.dataset.read;
  });
}
document.addEventListener('input', (e) => { if (e.target.type === 'date' && e.target.closest('.f')) readDates(e.target.closest('.f').parentElement); });

/** Lets a box's new content rise in. The styles are in crm.css. */
export function enter(box) {
  box.classList.remove('enter');
  void box.offsetWidth;
  box.classList.add('enter');
  readDates(box);
}

/** Counts every [data-count] number up from zero. */
export function countUp(root) {
  if (still()) return;
  $$('[data-count]', root).forEach((el) => {
    const end = Number(el.dataset.count);
    if (!end) return;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / 550);
      el.firstChild.nodeValue = String(Math.round(end * (1 - (1 - p) ** 3)));
      if (p < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    el.firstChild.nodeValue = '0';
    requestAnimationFrame(tick);
  });
}

/* ---------- Toasts ---------- */
function toastBox() {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    box.setAttribute('aria-live', 'polite');
    document.body.append(box);
  }
  return box;
}

export function toast(message, tone = '') {
  if (!message) return;
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = message;
  toastBox().append(el);
  setTimeout(() => el.remove(), 4500);
}

/**
 * Shows a message with Undo for five seconds and runs `commit` only when the time passes without Undo.
 * Closing the tab counts as "no undo", so the change is still sent.
 */
export function undoToast(message, commit, undone = () => {}) {
  const el = document.createElement('div');
  el.className = 'toast undo';
  el.innerHTML = `<span>${esc(message)}</span><button class="btn sm">Undo</button>`;
  toastBox().append(el);
  let finished = false;
  const finish = (leaving) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    window.removeEventListener('pagehide', onLeave);
    el.remove();
    commit({ keepalive: leaving }).catch((error) => toast(error.message, 'bad'));
  };
  const onLeave = () => finish(true);
  const timer = setTimeout(() => finish(false), 5000);
  window.addEventListener('pagehide', onLeave);
  $('button', el).addEventListener('click', () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    window.removeEventListener('pagehide', onLeave);
    el.remove();
    undone();
  });
}

/* ---------- Dialogs ---------- */
export function closeModal() {
  const open = $('#modal');
  if (open) open.remove();
}

/** A dialog with a form. `onSubmit(values)` may throw ApiError to keep it open with the message shown. */
export function modal({ title, body, submit, danger = false, onSubmit }) {
  closeModal();
  const back = document.activeElement;
  const el = document.createElement('div');
  el.id = 'modal';
  el.innerHTML = `<form class="dialog form" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate><h3>${esc(title)}</h3>${body}
    <div class="dialog-actions"><button type="button" class="btn" data-close>Close</button><button class="btn pri${danger ? ' danger' : ''}">${esc(submit)}</button></div></form>`;
  document.body.append(el);
  const form = $('form', el);
  readDates(form);
  const close = () => { el.remove(); if (back && back.isConnected) back.focus(); };
  let typed = false;
  form.addEventListener('input', () => { typed = true; });
  // A click beside the dialog closes it only while nothing has been typed, so a written reason is not lost.
  el.addEventListener('mousedown', (e) => { if (e.target === el && !typed) close(); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key !== 'Tab') return;
    // Tab and Shift+Tab go round inside the dialog.
    const stops = $$('input, select, textarea, button, a[href]', form).filter((x) => !x.disabled && x.offsetParent !== null);
    const edge = e.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? stops.at(-1) : stops[0]).focus();
    }
  });
  $('[data-close]', el).addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await busy($('.btn.pri', form), () => onSubmit(formValues(form)), form)) close();
  });
  // A hidden field can't take focus; focus would then stay behind the dialog and Esc would not reach it.
  const first = $('input:not([type=hidden]), textarea, select', form);
  if (first) first.focus();
}

/** The reason box of a dialog. */
export const reasonField = (max, label = 'Reason') => field('reason', label, textarea('reason', '', `rows="3" maxlength="${max}"`), { required: true });

export function requireReason(reason, min) {
  if (!reason || reason.length < min) refuse('reason', `Write a reason of at least ${min} characters`);
}

/** Throws the same kind of error the server would, for checks done before the undo toast. */
export function refuse(fieldName, message) {
  throw new ApiError(400, { error: message, field: fieldName });
}

/* ---------- Tables ---------- */

/** Copies each column's heading onto its cells, so a table can become labelled cards on a phone. */
export function labelTables(root) {
  // A heading's words only: sort arrows (aria-hidden) are left out, and a second line such as "Created time" is kept apart.
  const headText = (th) => {
    const parts = [];
    const walk = (node) => node.childNodes.forEach((n) => {
      if (n.nodeType === 3) { const t = n.textContent.trim(); if (t) parts.push(t); }
      else if (n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true') walk(n);
    });
    walk(th);
    return parts.join(' · ');
  };
  const label = () => $$('.tbl', root).forEach((table) => {
    const heads = $$('thead th', table).map(headText);
    $$('tbody tr', table).forEach((tr, row) => {
      // Row number for the staggered entrance; far rows arrive together.
      tr.style.setProperty('--i', Math.min(row, 14));
      [...tr.cells].forEach((td, i) => { if (heads[i] && td.dataset.l !== heads[i]) td.dataset.l = heads[i]; });
    });
  });
  new MutationObserver(label).observe(root, { childList: true, subtree: true });
  label();
}

export const table = (heads, rows) =>
  `<div class="tbl-wrap"><table class="tbl"><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

/* ---------- Printing ---------- */

/** Prints only this HTML, through #print. */
export function printHtml(html) {
  let box = $('#print');
  if (!box) {
    box = document.createElement('div');
    box.id = 'print';
    document.body.append(box);
  }
  box.innerHTML = html;
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    box.innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  // Images (an invoice's signature and seal) are waited for, at most 3 s, so they are on the printed page.
  const loading = [...box.querySelectorAll('img')].filter((img) => !img.complete)
    .map((img) => new Promise((resolve) => { img.addEventListener('load', resolve); img.addEventListener('error', resolve); }));
  Promise.race([Promise.all(loading), new Promise((resolve) => setTimeout(resolve, 3000))]).then(() => window.print());
}
