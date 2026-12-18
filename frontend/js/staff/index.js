// Staff Management: My work (everyone), and for Admin and Technical Manager the staff list, work assignments,
// progress with completion photos, and certificate expiry.

import { $, $$, ApiError, badge, busy, csrfToken, daysBetween, empty, esc, field, fmtDate, fmtTime, get, input, modal,
  options, pageHead, patch, post, put, del, REQUEST_STATUS, select, skeleton, table, textarea, toast, today } from '../core.js';
import { clientPicker } from '../views/shared.js';
import '../../css/staff.css';

const TABS = [['mine', 'My work'], ['people', 'Staff'], ['tasks', 'Work assignments'], ['progress', 'Progress'], ['certificates', 'Certificates']];
const CATEGORY = { QA_ENGINEER: 'QA Engineer', TECHNICAL_MANAGER: 'Technical Manager', RSO: 'RSO', QUALITY_MANAGER: 'Quality Manager', ACCOUNTS: 'Accounts', ADMIN: 'Admin', OTHER: 'Other' };
const TYPE = { QA_VISIT: 'QA visit', RETEST: 'Re-test', REPORT: 'Report preparation', ELORA_UPLOAD: 'eLORA upload', CALIBRATION: 'Instrument calibration', CLIENT_FOLLOW_UP: 'Client follow-up', OTHER: 'Other' };
const PRIORITY = { NORMAL: 'Normal', HIGH: 'High', URGENT: 'Urgent' };
const STATUS = { OPEN: ['Open', 'grey'], IN_PROGRESS: ['In progress', 'blue'], DONE: ['Done', 'green'] };
const MAX_PHOTO = 1.9 * 1024 * 1024;

export async function staffPage(box, me, to) {
  box.classList.add('staff-page');
  const { manager } = await get('/api/staff/me');
  const tabs = manager ? TABS : TABS.slice(0, 1);
  const tab = tabs.some(([k]) => k === to.params[0]) ? to.params[0] : 'mine';
  box.innerHTML = pageHead('Staff Management', '', manager ? 'Staff, work assignments, progress and certificates.' : 'Your work, and proof of completion.') +
    `<div class="tabs">${tabs.map(([k, l]) => `<a href="#staff-management/${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</a>`).join('')}</div><div data-tab>${skeleton()}</div>`;
  const host = $('[data-tab]', box);
  ({ mine, people, tasks, progress, certificates })[tab](host, me);
}

const statusBadge = (t) => badge(...STATUS[t.status]) + (t.overdue ? ' ' + badge('Overdue', 'red') : '');
const dueText = (t) => (t.dueDate ? fmtDate(t.dueDate) : '—');
const photoLink = (t) => (t.hasPhoto ? `<button class="btn sm" data-photo="${t.id}">View photo</button>` : '');

/* ---------- My work ---------- */

async function mine(host, me) {
  const r = await get('/api/staff/my-work');
  if (!r.linked) {
    host.innerHTML = visitList(r.visits) + empty('Your sign-in is not linked to a staff record yet, so no work can be given to you here. Ask an administrator to link it under Staff Management → Staff.');
    return;
  }
  const reload = () => mine(host, me);
  host.innerHTML = visitList(r.visits) + `<h3 class="staff-h">Work</h3>` + (r.items.length ? `<div class="work-cards">${r.items.map((t) => `<article class="work-card">
      <header><b>${esc(t.title)}</b>${statusBadge(t)}</header>
      ${t.reopenReason ? `<div class="note amber">Sent back: ${esc(t.reopenReason)}</div>` : ''}
      <div class="sub">${esc(TYPE[t.type])}${t.clientName ? ' · ' + esc(t.clientName) : ''} · Due ${esc(dueText(t))} · ${esc(PRIORITY[t.priority])}</div>
      ${t.notes ? `<p>${esc(t.notes)}</p>` : ''}
      ${t.status === 'DONE' ? `<div class="sub">Completed ${esc(fmtTime(t.completedAt))}${t.completionNote ? ' · ' + esc(t.completionNote) : ''}</div>` : ''}
      <footer>${t.status === 'OPEN' ? `<button class="btn" data-start="${t.id}">Start</button>` : ''}
        ${t.status !== 'DONE' ? `<button class="btn pri" data-complete="${t.id}">Complete with photo</button>` : photoLink(t)}</footer>
    </article>`).join('')}</div>` : empty('No work assigned to you right now.'));
  $$('[data-start]', host).forEach((b) => b.addEventListener('click', () => busy(b, async () => { await post(`/api/staff/tasks/${b.dataset.start}/start`); toast('Started'); reload(); })));
  $$('[data-complete]', host).forEach((b) => b.addEventListener('click', () => completeDialog(r.items.find((t) => String(t.id) === b.dataset.complete), me, reload)));
  wirePhotos(host);
}

/** Visits the Scheduler has booked for you; they are planned in the Scheduler and shown here so all your work is in one place. */
function visitList(visits) {
  if (!visits || !visits.length) return '';
  return `<h3 class="staff-h">My visits (from the Scheduler)</h3>` + table(['Date', 'Client', 'Request', 'Status'], visits.map((v) => `<tr>
    <td class="nw">${esc(fmtDate(v.visitDate))}${v.visitDate === today() ? ' ' + badge('Today', 'blue') : ''}</td><td><b>${esc(v.clientName)}</b><div class="sub">${esc(v.city || '')}</div></td>
    <td class="mono">${esc(v.requestNo)}</td><td>${esc(REQUEST_STATUS[v.status] || v.status)}</td></tr>`));
}

function completeDialog(task, me, reload) {
  modal({
    title: `Complete: ${task.title}`, submit: 'Mark as done',
    body: `<div class="f wide" data-field="photo"><label for="f-photo">Photo of the completed work <i>*</i></label>
        <input id="f-photo" type="file" accept="image/*" capture="environment">
        <div class="hint">On a phone this opens the camera. The date, time and your name are written on the photo.</div><div class="err" role="alert"></div>
        <img class="photo-preview" alt="" hidden></div>` +
      field('note', 'Note (optional)', textarea('note', '', 'rows="2" maxlength="1000"'), { wide: true }),
    onSubmit: async (v) => {
      const file = $('#modal #f-photo').files[0];
      if (!file) throw new ApiError(400, { error: 'Take or choose a photo of the completed work', field: 'photo' });
      const stamped = await stampPhoto(file, me.name);
      const form = new FormData();
      form.append('photo', stamped, 'completion.jpg');
      if (v.note) form.append('note', v.note);
      // The time the camera wrote into the photo. Files without it (screenshots, edited copies) send none, and only
      // the server's own completion time is shown.
      const taken = await exifTakenAt(file);
      if (taken) form.append('photoTakenAt', taken);
      await upload(`/api/staff/tasks/${task.id}/complete`, form);
      toast('Work completed');
      reload();
    }
  });
  const fileInput = $('#modal #f-photo');
  fileInput.addEventListener('change', async () => {
    const preview = $('#modal .photo-preview');
    if (!fileInput.files[0]) { preview.hidden = true; return; }
    preview.src = URL.createObjectURL(await stampPhoto(fileInput.files[0], me.name));
    preview.hidden = false;
  });
}

/**
 * DateTimeOriginal from a JPEG's EXIF, as an ISO time in India (cameras record local time without a zone), or null.
 * Reads only the first 128 KB, where EXIF lives.
 */
async function exifTakenAt(file) {
  try {
    const view = new DataView(await file.slice(0, 131072).arrayBuffer());
    if (view.getUint16(0) !== 0xffd8) return null;
    let at = 2;
    while (at + 4 < view.byteLength) {
      const marker = view.getUint16(at);
      const size = view.getUint16(at + 2);
      if (marker === 0xffe1 && view.getUint32(at + 4) === 0x45786966) return readExif(view, at + 10);
      if ((marker & 0xff00) !== 0xff00) return null;
      at += 2 + size;
    }
  } catch (_) { /* not readable: no camera time */ }
  return null;
}

function readExif(view, tiff) {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (o) => view.getUint16(tiff + o, little);
  const u32 = (o) => view.getUint32(tiff + o, little);
  const find = (dir, tag) => {
    const count = u16(dir);
    for (let i = 0; i < count; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12;
    return -1;
  };
  const exifPointer = find(u32(4), 0x8769);
  if (exifPointer < 0) return null;
  const entry = find(u32(exifPointer + 8), 0x9003);
  if (entry < 0) return null;
  const offset = u32(entry + 8);
  let text = '';
  for (let i = 0; i < 19; i++) text += String.fromCharCode(view.getUint8(tiff + offset + i));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+05:30` : null;
}

/** Draws the photo with a band showing date, time and name, and shrinks it to a JPEG under 2 MB. */
async function stampPhoto(file, name) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const g = canvas.getContext('2d');
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
  const size = Math.max(16, Math.round(canvas.width / 40));
  const band = size * 2.2;
  g.fillStyle = 'rgba(0, 0, 0, .6)';
  g.fillRect(0, canvas.height - band, canvas.width, band);
  g.fillStyle = '#fff';
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.textBaseline = 'middle';
  g.fillText(`${when} IST · ${name}`, size * 0.8, canvas.height - band / 2);
  for (let quality = 0.85; quality > 0.3; quality -= 0.15) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_PHOTO) return blob;
  }
  throw new ApiError(400, { error: 'The photo is too large. Take it again at a lower resolution.', field: 'photo' });
}

/** Sends a multipart form with the CSRF token, and raises the server's refusal like the other calls do. */
async function upload(path, form) {
  const res = await fetch(path, { method: 'POST', body: form, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-XSRF-TOKEN': await csrfToken() } });
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch (_) { /* no body */ }
    throw new ApiError(res.status, data);
  }
}

function wirePhotos(host) {
  $$('[data-photo]', host).forEach((b) => b.addEventListener('click', () => {
    const box = document.createElement('div');
    box.className = 'photo-viewer';
    const earlier = b.dataset.event ? `?eventId=${encodeURIComponent(b.dataset.event)}` : '';
    box.innerHTML = `<img src="/api/staff/tasks/${encodeURIComponent(b.dataset.photo)}/photo${earlier}" alt="Completion photo"><button class="btn" type="button">Close</button>`;
    const close = () => box.remove();
    box.addEventListener('click', (e) => { if (e.target === box || e.target.tagName === 'BUTTON') close(); });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
    document.body.append(box);
  }));
}

/* ---------- Staff ---------- */

async function people(host, me) {
  const list = await get('/api/staff/people');
  const reload = () => people(host, me);
  host.innerHTML = '<div class="toolbar"><span class="sp"></span><button class="btn pri" data-add>Add staff member</button></div>' +
    (list.length ? table(['Name', 'Category', 'Phone', 'Sign-in', 'RSO / QA certificate', 'TLD badge', 'Status', ''], list.map((s) => `<tr>
      <td><b>${esc(s.name)}</b><div class="sub">${esc(s.designation)}</div></td><td>${esc(CATEGORY[s.category])}</td><td>${esc(s.phone || '—')}</td>
      <td class="mono">${esc(s.username || '—')}</td><td>${certBadge(s.rsoValidUntil)}</td><td>${certBadge(s.tldNextExchange)}</td>
      <td>${s.active ? badge('Active', 'green') : badge('Inactive', 'grey')}</td><td><button class="btn sm" data-edit="${s.id}">Edit</button></td></tr>`))
      : empty('No staff added yet. Add engineers and office staff, with their RSO / QA certificate and TLD badge details.'));
  $('[data-add]', host).addEventListener('click', () => staffDialog(null, me, reload));
  $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => staffDialog(list.find((s) => String(s.id) === b.dataset.edit), me, reload)));
}

async function staffDialog(s, me, reload) {
  const canCreateLogin = !s && me.role === 'ADMIN';
  const [logins, opts] = await Promise.all([get('/api/staff/logins' + (s ? `?staffId=${s.id}` : '')),
    canCreateLogin ? get('/api/settings/options') : null]);
  // Only an administrator may disable sign-ins, and there is one to disable only when it is linked and active.
  const canDisable = me.role === 'ADMIN' && !!s && s.userId !== me.id && logins.some((u) => u.id === s.userId && u.active);
  const v = (k) => (s ? s[k] ?? '' : '');
  const loginOptions = `<option value="">No sign-in</option>` + (canCreateLogin ? '<option value="new">Create a new sign-in…</option>' : '') + logins.map((u) => `<option value="${u.id}"${s && s.userId === u.id ? ' selected' : ''}>${esc(u.name)} (${esc(u.username)}${u.active ? '' : ', disabled'})</option>`).join('');
  modal({
    title: s ? `Edit ${s.name}` : 'Add staff member', submit: 'Save',
    body: field('name', 'Full name', input('name', v('name'), 'maxlength="120" data-rule="person"'), { required: true }) +
      field('designation', 'Designation', input('designation', v('designation'), 'maxlength="120"')) +
      field('category', 'Category', select('category', options(CATEGORY, s ? s.category : 'QA_ENGINEER'))) +
      field('qualification', 'Qualification', input('qualification', v('qualification'), 'maxlength="160"')) +
      field('phone', 'Phone', input('phone', v('phone'), 'maxlength="20"')) +
      field('email', 'Email', input('email', v('email'), 'type="email" maxlength="120"')) +
      field('joinedOn', 'Joined on', input('joinedOn', v('joinedOn'), 'type="date"')) +
      field('active', 'Status', select('active', options({ true: 'Active', false: 'Inactive' }, String(s ? s.active : true)))) +
      field('rsoCertificate', 'RSO / QA certificate no.', input('rsoCertificate', v('rsoCertificate'), 'maxlength="60"')) +
      field('rsoValidUntil', 'Certificate valid until', input('rsoValidUntil', v('rsoValidUntil'), 'type="date"')) +
      field('tldBadge', 'TLD badge no.', input('tldBadge', v('tldBadge'), 'maxlength="60"')) +
      field('tldNextExchange', 'Next TLD exchange', input('tldNextExchange', v('tldNextExchange'), 'type="date"')) +
      field('userId', 'Sign-in', select('userId', loginOptions), { hint: 'Without a sign-in, work can\'t be given to this person: only they can complete it.', wide: true }) +
      (canDisable ? '<label class="wide" data-stop hidden><input type="checkbox" name="disableLogin" checked> Also disable their sign-in, so they can no longer log in</label>' : '') +
      (canCreateLogin ? `<div class="new-login wide" hidden>
        ${field('loginUsername', 'Username', input('loginUsername', '', 'maxlength="64" autocapitalize="none" spellcheck="false"'), { hint: 'Lowercase letters, digits, dot, dash or underscore', required: true })}
        ${field('loginPassword', 'Password', input('loginPassword', '', 'type="password" autocomplete="new-password" maxlength="128"'), { hint: 'At least 12 characters', required: true })}
        ${field('loginRole', 'Role', select('loginRole', opts.roles.map((r) => `<option value="${r.id}"${r.builtIn && r.baseRole === 'ENGINEER' ? ' selected' : ''}>${esc(r.name)}</option>`).join('')))}</div>` : ''),
    onSubmit: async (f) => {
      const creating = f.userId === 'new';
      const staff = { ...f, active: f.active === 'true', userId: f.userId && !creating ? Number(f.userId) : null };
      const stop = canDisable && !staff.active && staff.userId === s.userId && $('#modal [name="disableLogin"]').checked;
      if (s) await put(`/api/staff/people/${s.id}`, staff);
      else await post('/api/staff/people', { staff, login: creating ? { username: f.loginUsername, password: $('#modal #f-loginPassword').value,
        roleId: Number(f.loginRole) } : null });
      if (stop) await patch(`/api/settings/users/${s.userId}/active`, { active: false });
      toast('Staff member saved');
      reload();
    }
  });
  const pick = $('#modal #f-userId');
  const extra = $('#modal .new-login');
  const stopRow = $('#modal [data-stop]');
  const status = $('#modal #f-active');
  if (stopRow) {
    const show = () => { stopRow.hidden = status.value !== 'false'; };
    status.addEventListener('change', show);
    show();
  }
  if (extra) pick.addEventListener('change', () => { extra.hidden = pick.value !== 'new'; });
}

/* ---------- Work assignments ---------- */

async function tasks(host) {
  const [list, staff] = await Promise.all([get('/api/staff/tasks'), get('/api/staff/people')]);
  const active = staff.filter((s) => s.active);
  // Only the assignee can complete work, so only staff with a sign-in can be given it.
  const assignable = active.filter((s) => s.userId);
  const reload = () => tasks(host);
  host.innerHTML = `<div class="toolbar"><select data-status><option value="">All statuses</option>${options(Object.fromEntries(Object.entries(STATUS).map(([k, [l]]) => [k, l])), '')}</select>
      <select data-assignee><option value="">Everyone</option>${active.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <label class="tick"><input type="checkbox" data-overdue> Overdue only</label><span class="sp"></span>
      <button class="btn pri" data-add${assignable.length ? '' : ' disabled'}>Assign work</button></div>
      ${assignable.length ? '' : `<div class="note">${active.length ? 'None of your staff has a sign-in yet. Link one under' : 'Add a staff member with a sign-in first, under'} <a href="#staff-management/people">Staff</a>, then assign work to them.</div>`}
      <div data-list></div>`;
  const draw = () => {
    const st = $('[data-status]', host).value; const who = $('[data-assignee]', host).value; const late = $('[data-overdue]', host).checked;
    const rows = list.filter((t) => (!st || t.status === st) && (!who || String(t.assigneeId) === who) && (!late || t.overdue));
    $('[data-list]', host).innerHTML = rows.length ? table(['Work', 'Assigned to', 'Due', 'Priority', 'Status', ''], rows.map((t) => `<tr>
      <td><b>${esc(t.title)}</b><div class="sub">${esc(TYPE[t.type])}${t.clientName ? ' · ' + esc(t.clientName) : ''}</div></td>
      <td>${esc(t.assigneeName)}</td><td class="nw">${esc(dueText(t))}</td><td>${badge(PRIORITY[t.priority], t.priority === 'URGENT' ? 'red' : t.priority === 'HIGH' ? 'amber' : 'grey')}</td>
      <td>${statusBadge(t)}${t.status === 'DONE' ? `<div class="sub">${esc(fmtTime(t.completedAt))}</div>` : ''}</td>
      <td class="nw">${t.status === 'DONE' ? `${photoLink(t)} <button class="btn sm" data-reopen="${t.id}">Send back</button>` : `<button class="btn sm" data-edit="${t.id}">Edit</button> <button class="btn sm" data-del="${t.id}">Delete</button>`}
        <button class="btn sm" data-history="${t.id}">History</button>${t.reopenCount ? `<div class="sub">Sent back ${t.reopenCount}×</div>` : ''}</td></tr>`))
      : empty(list.length ? 'No work matches.' : 'No work assigned yet.');
    $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => taskDialog(list.find((t) => String(t.id) === b.dataset.edit), assignable, reload)));
    $$('[data-reopen]', host).forEach((b) => b.addEventListener('click', () => {
      const t = list.find((x) => String(x.id) === b.dataset.reopen);
      modal({ title: `Send back: ${t.title}`, submit: 'Send back',
        body: `<p>${esc(t.assigneeName)} will see it in My work again, with your reason, and must complete it with a new photo. The earlier photo stays in the history.</p>` +
          field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="500" placeholder="e.g. The photo does not show the machine\'s serial plate"'), { required: true, wide: true }),
        onSubmit: async (v) => { await post(`/api/staff/tasks/${t.id}/reopen`, { reason: v.reason }); toast('Sent back'); reload(); } });
    }));
    $$('[data-history]', host).forEach((b) => b.addEventListener('click', () => historyDialog(list.find((t) => String(t.id) === b.dataset.history))));
    $$('[data-del]', host).forEach((b) => b.addEventListener('click', () => {
      const t = list.find((x) => String(x.id) === b.dataset.del);
      modal({ title: 'Delete this work?', submit: 'Delete', danger: true, body: `<p>${esc(t.title)} — assigned to ${esc(t.assigneeName)}.</p>`,
        onSubmit: async () => { await del(`/api/staff/tasks/${t.id}`); toast('Deleted'); reload(); } });
    }));
    wirePhotos(host);
  };
  ['[data-status]', '[data-assignee]', '[data-overdue]'].forEach((sel) => $(sel, host).addEventListener('change', draw));
  const add = $('[data-add]', host);
  if (add) add.addEventListener('click', () => taskDialog(null, assignable, reload));
  draw();
}

function taskDialog(t, staff, reload) {
  const v = (k) => (t ? t[k] ?? '' : '');
  let clientId = t ? t.clientId : null;
  let requestId = t ? t.requestId : null;
  modal({
    title: t ? 'Edit work' : 'Assign work', submit: 'Save',
    body: field('title', 'Work to be done', input('title', v('title'), 'maxlength="200"'), { required: true, wide: true }) +
      field('type', 'Type', select('type', options(TYPE, t ? t.type : 'QA_VISIT'))) +
      field('priority', 'Priority', select('priority', options(PRIORITY, t ? t.priority : 'NORMAL'))) +
      field('assigneeId', 'Assign to', select('assigneeId', staff.map((s) => `<option value="${s.id}"${t && t.assigneeId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')), { required: true }) +
      field('dueDate', 'Due date', input('dueDate', v('dueDate'), `type="date" min="${t && t.dueDate < today() ? t.dueDate : today()}"`)) +
      `<div class="f wide" data-field="clientId"><label>Client (optional)</label><div data-client></div><div class="err" role="alert"></div></div>` +
      field('requestId', 'Service request (optional)', select('requestId', '<option value="">Choose a client first</option>', 'disabled'), { wide: true }) +
      field('notes', 'Notes', textarea('notes', v('notes'), 'rows="3" maxlength="2000"'), { wide: true }),
    onSubmit: async (f) => {
      const body = { ...f, assigneeId: Number(f.assigneeId), clientId, requestId: $('#modal #f-requestId').value ? Number($('#modal #f-requestId').value) : null };
      if (t) await put(`/api/staff/tasks/${t.id}`, body); else await post('/api/staff/tasks', body);
      toast('Work saved');
      reload();
    }
  });
  const requests = $('#modal #f-requestId');
  const loadRequests = async () => {
    if (!clientId) { requests.innerHTML = '<option value="">Choose a client first</option>'; requests.disabled = true; return; }
    const r = await get(`/api/requests?clientId=${clientId}`);
    requests.innerHTML = '<option value="">None</option>' + r.items.filter((x) => x.status !== 'CANCELLED')
      .map((x) => `<option value="${x.id}"${x.id === requestId ? ' selected' : ''}>${esc(x.requestNo)} · ${esc(fmtDate(x.requestDate))} · ${esc(REQUEST_STATUS[x.status] || x.status)}</option>`).join('');
    requests.disabled = false;
  };
  requests.addEventListener('change', () => { requestId = requests.value ? Number(requests.value) : null; });
  clientPicker($('#modal [data-client]'), { onPick: (c) => { clientId = c ? c.id : null; requestId = null; loadRequests(); }, preset: t && t.clientId ? { id: t.clientId, name: t.clientName, city: '' } : null });
  loadRequests();
}

const EVENT = { ASSIGNED: 'Assigned', STARTED: 'Started', COMPLETED: 'Completed with photo', REOPENED: 'Sent back' };

/** Every step of a piece of work, with the photo of each completion, including those that were sent back. */
async function historyDialog(t) {
  const events = await get(`/api/staff/tasks/${t.id}/history`);
  modal({ title: `History: ${t.title}`, submit: 'Close', onSubmit: async () => {},
    body: `<ol class="work-history">${events.map((e) => `<li><b>${esc(EVENT[e.kind] || e.kind)}</b> · ${esc(e.userName)} · ${esc(fmtTime(e.at))}
      ${e.note ? `<div class="sub">${esc(e.note)}</div>` : ''}${e.photoTakenAt ? `<div class="sub">Photo taken ${esc(fmtTime(e.photoTakenAt))}</div>` : ''}
      ${e.hasPhoto ? `<button type="button" class="thumb" data-photo="${t.id}" data-event="${e.id}"><img src="/api/staff/tasks/${t.id}/photo?eventId=${e.id}" alt="Photo" loading="lazy"></button>` : ''}</li>`).join('')}</ol>` });
  wirePhotos($('#modal'));
}

/* ---------- Progress ---------- */

async function progress(host) {
  const p = await get('/api/staff/progress');
  host.innerHTML = (p.people.length ? table(['Staff', 'Open', 'In progress', 'Done (30 days)', 'Overdue', 'On time'], p.people.map((s) => `<tr>
      <td><b>${esc(s.name)}</b><div class="sub">${esc(s.designation)}</div></td><td>${s.open}</td><td>${s.inProgress}</td><td>${s.doneRecently}</td>
      <td>${s.overdue ? badge(String(s.overdue), 'red') : '0'}</td><td>${s.doneWithDue ? Math.round((100 * s.onTime) / s.doneWithDue) + '%' : '—'}</td></tr>`))
    : empty('No active staff yet.')) +
    `<h3 class="staff-h">Latest completions</h3>` +
    (p.recent.length ? `<div class="work-cards">${p.recent.map((t) => `<article class="work-card done">
      <button class="thumb" data-photo="${t.id}" aria-label="View photo"><img src="/api/staff/tasks/${t.id}/photo" alt="" loading="lazy"></button>
      <div><b>${esc(t.title)}</b><div class="sub">${esc(t.assigneeName)} · ${esc(TYPE[t.type])}${t.clientName ? ' · ' + esc(t.clientName) : ''}</div>
      <div class="sub">Completed ${esc(fmtTime(t.completedAt))}${t.photoTakenAt ? ` · photo taken ${esc(fmtTime(t.photoTakenAt))}` : ''}</div>
      ${t.completionNote ? `<p>${esc(t.completionNote)}</p>` : ''}</div></article>`).join('')}</div>` : empty('No work completed yet.'));
  wirePhotos(host);
}

/* ---------- Certificates ---------- */

function certBadge(date) {
  if (!date) return badge('Not on file', 'grey');
  const days = daysBetween(today(), date);
  return days < 0 ? badge('Expired', 'red') : days <= 30 ? badge(`Due in ${days}d`, 'amber') : badge(`Valid to ${fmtDate(date)}`, 'green');
}

async function certificates(host) {
  const list = (await get('/api/staff/people')).filter((s) => s.active);
  host.innerHTML = list.length ? table(['Staff', 'RSO / QA certificate', 'Valid until', 'TLD badge', 'Next exchange'], list.map((s) => `<tr>
    <td><b>${esc(s.name)}</b><div class="sub">${esc(s.designation)}</div></td><td class="mono">${esc(s.rsoCertificate || '—')}</td><td>${certBadge(s.rsoValidUntil)}</td>
    <td class="mono">${esc(s.tldBadge || '—')}</td><td>${certBadge(s.tldNextExchange)}</td></tr>`)) : empty('Certificates appear here once staff are added.');
}
