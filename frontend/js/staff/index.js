// Staff Management: My work (everyone), and for Admin and Technical Manager the staff list, work assignments,
// progress with completion photos, and certificate expiry.

import { $, $$, ApiError, badge, busy, csrfToken, daysBetween, empty, esc, field, fmtDate, fmtTime, get, input, modal,
  options, pageHead, post, put, del, select, skeleton, table, textarea, toast, today } from '../core.js';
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
    host.innerHTML = empty('Your sign-in is not linked to a staff record yet. Ask an administrator to link it under Staff Management → Staff.');
    return;
  }
  const reload = () => mine(host, me);
  host.innerHTML = r.items.length ? `<div class="work-cards">${r.items.map((t) => `<article class="work-card">
      <header><b>${esc(t.title)}</b>${statusBadge(t)}</header>
      <div class="sub">${esc(TYPE[t.type])}${t.clientName ? ' · ' + esc(t.clientName) : ''} · Due ${esc(dueText(t))} · ${esc(PRIORITY[t.priority])}</div>
      ${t.notes ? `<p>${esc(t.notes)}</p>` : ''}
      ${t.status === 'DONE' ? `<div class="sub">Completed ${esc(fmtTime(t.completedAt))}${t.completionNote ? ' · ' + esc(t.completionNote) : ''}</div>` : ''}
      <footer>${t.status === 'OPEN' ? `<button class="btn" data-start="${t.id}">Start</button>` : ''}
        ${t.status !== 'DONE' ? `<button class="btn pri" data-complete="${t.id}">Complete with photo</button>` : photoLink(t)}</footer>
    </article>`).join('')}</div>` : empty('No work assigned to you right now.');
  $$('[data-start]', host).forEach((b) => b.addEventListener('click', () => busy(b, async () => { await post(`/api/staff/tasks/${b.dataset.start}/start`); toast('Started'); reload(); })));
  $$('[data-complete]', host).forEach((b) => b.addEventListener('click', () => completeDialog(r.items.find((t) => String(t.id) === b.dataset.complete), me, reload)));
  wirePhotos(host);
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
      // The phone's own time for the picture; the server keeps its own completion time beside it.
      if (file.lastModified) form.append('photoTakenAt', new Date(file.lastModified).toISOString());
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
    box.innerHTML = `<img src="/api/staff/tasks/${encodeURIComponent(b.dataset.photo)}/photo" alt="Completion photo"><button class="btn" type="button">Close</button>`;
    const close = () => box.remove();
    box.addEventListener('click', (e) => { if (e.target === box || e.target.tagName === 'BUTTON') close(); });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
    document.body.append(box);
  }));
}

/* ---------- Staff ---------- */

async function people(host) {
  const list = await get('/api/staff/people');
  const reload = () => people(host);
  host.innerHTML = '<div class="toolbar"><span class="sp"></span><button class="btn pri" data-add>Add staff member</button></div>' +
    (list.length ? table(['Name', 'Category', 'Phone', 'Sign-in', 'RSO / QA certificate', 'TLD badge', 'Status', ''], list.map((s) => `<tr>
      <td><b>${esc(s.name)}</b><div class="sub">${esc(s.designation)}</div></td><td>${esc(CATEGORY[s.category])}</td><td>${esc(s.phone || '—')}</td>
      <td class="mono">${esc(s.username || '—')}</td><td>${certBadge(s.rsoValidUntil)}</td><td>${certBadge(s.tldNextExchange)}</td>
      <td>${s.active ? badge('Active', 'green') : badge('Inactive', 'grey')}</td><td><button class="btn sm" data-edit="${s.id}">Edit</button></td></tr>`))
      : empty('No staff added yet. Add engineers and office staff, with their RSO / QA certificate and TLD badge details.'));
  $('[data-add]', host).addEventListener('click', () => staffDialog(null, reload));
  $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => staffDialog(list.find((s) => String(s.id) === b.dataset.edit), reload)));
}

async function staffDialog(s, reload) {
  const logins = await get('/api/staff/logins' + (s ? `?staffId=${s.id}` : ''));
  const v = (k) => (s ? s[k] ?? '' : '');
  const loginOptions = `<option value="">No sign-in</option>` + logins.map((u) => `<option value="${u.id}"${s && s.userId === u.id ? ' selected' : ''}>${esc(u.name)} (${esc(u.username)})</option>`).join('');
  modal({
    title: s ? `Edit ${s.name}` : 'Add staff member', submit: 'Save',
    body: field('name', 'Full name', input('name', v('name'), 'maxlength="120"'), { required: true }) +
      field('designation', 'Designation', input('designation', v('designation'), 'maxlength="120"')) +
      field('category', 'Category', select('category', options(CATEGORY, s ? s.category : 'QA_ENGINEER'))) +
      field('qualification', 'Qualification', input('qualification', v('qualification'), 'maxlength="160"')) +
      field('phone', 'Phone', input('phone', v('phone'), 'maxlength="40"')) +
      field('email', 'Email', input('email', v('email'), 'type="email" maxlength="120"')) +
      field('joinedOn', 'Joined on', input('joinedOn', v('joinedOn'), 'type="date"')) +
      field('active', 'Status', select('active', options({ true: 'Active', false: 'Inactive' }, String(s ? s.active : true)))) +
      field('rsoCertificate', 'RSO / QA certificate no.', input('rsoCertificate', v('rsoCertificate'), 'maxlength="60"')) +
      field('rsoValidUntil', 'Certificate valid until', input('rsoValidUntil', v('rsoValidUntil'), 'type="date"')) +
      field('tldBadge', 'TLD badge no.', input('tldBadge', v('tldBadge'), 'maxlength="60"')) +
      field('tldNextExchange', 'Next TLD exchange', input('tldNextExchange', v('tldNextExchange'), 'type="date"')) +
      field('userId', 'Sign-in', select('userId', loginOptions), { hint: 'Links "My work" to this person. Create sign-ins, and choose their modules, under Settings → Users & access.', wide: true }),
    onSubmit: async (f) => {
      const body = { ...f, active: f.active === 'true', userId: f.userId ? Number(f.userId) : null };
      if (s) await put(`/api/staff/people/${s.id}`, body); else await post('/api/staff/people', body);
      toast('Staff member saved');
      reload();
    }
  });
}

/* ---------- Work assignments ---------- */

async function tasks(host) {
  const [list, staff] = await Promise.all([get('/api/staff/tasks'), get('/api/staff/people')]);
  const active = staff.filter((s) => s.active);
  const reload = () => tasks(host);
  host.innerHTML = `<div class="toolbar"><select data-status><option value="">All statuses</option>${options(Object.fromEntries(Object.entries(STATUS).map(([k, [l]]) => [k, l])), '')}</select>
      <select data-assignee><option value="">Everyone</option>${active.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>
      <label class="tick"><input type="checkbox" data-overdue> Overdue only</label><span class="sp"></span>
      ${active.length ? '<button class="btn pri" data-add>Assign work</button>' : ''}</div><div data-list></div>`;
  const draw = () => {
    const st = $('[data-status]', host).value; const who = $('[data-assignee]', host).value; const late = $('[data-overdue]', host).checked;
    const rows = list.filter((t) => (!st || t.status === st) && (!who || String(t.assigneeId) === who) && (!late || t.overdue));
    $('[data-list]', host).innerHTML = rows.length ? table(['Work', 'Assigned to', 'Due', 'Priority', 'Status', ''], rows.map((t) => `<tr>
      <td><b>${esc(t.title)}</b><div class="sub">${esc(TYPE[t.type])}${t.clientName ? ' · ' + esc(t.clientName) : ''}</div></td>
      <td>${esc(t.assigneeName)}</td><td class="nw">${esc(dueText(t))}</td><td>${badge(PRIORITY[t.priority], t.priority === 'URGENT' ? 'red' : t.priority === 'HIGH' ? 'amber' : 'grey')}</td>
      <td>${statusBadge(t)}${t.status === 'DONE' ? `<div class="sub">${esc(fmtTime(t.completedAt))}</div>` : ''}</td>
      <td class="nw">${t.status === 'DONE' ? photoLink(t) : `<button class="btn sm" data-edit="${t.id}">Edit</button> <button class="btn sm" data-del="${t.id}">Delete</button>`}</td></tr>`))
      : empty(active.length ? 'No work matches.' : 'Add staff first, then assign work to them.');
    $$('[data-edit]', host).forEach((b) => b.addEventListener('click', () => taskDialog(list.find((t) => String(t.id) === b.dataset.edit), active, reload)));
    $$('[data-del]', host).forEach((b) => b.addEventListener('click', () => {
      const t = list.find((x) => String(x.id) === b.dataset.del);
      modal({ title: 'Delete this work?', submit: 'Delete', danger: true, body: `<p>${esc(t.title)} — assigned to ${esc(t.assigneeName)}.</p>`,
        onSubmit: async () => { await del(`/api/staff/tasks/${t.id}`); toast('Deleted'); reload(); } });
    }));
    wirePhotos(host);
  };
  ['[data-status]', '[data-assignee]', '[data-overdue]'].forEach((sel) => $(sel, host).addEventListener('change', draw));
  const add = $('[data-add]', host);
  if (add) add.addEventListener('click', () => taskDialog(null, active, reload));
  draw();
}

function taskDialog(t, staff, reload) {
  const v = (k) => (t ? t[k] ?? '' : '');
  let clientId = t ? t.clientId : null;
  modal({
    title: t ? 'Edit work' : 'Assign work', submit: 'Save',
    body: field('title', 'Work to be done', input('title', v('title'), 'maxlength="200"'), { required: true, wide: true }) +
      field('type', 'Type', select('type', options(TYPE, t ? t.type : 'QA_VISIT'))) +
      field('priority', 'Priority', select('priority', options(PRIORITY, t ? t.priority : 'NORMAL'))) +
      field('assigneeId', 'Assign to', select('assigneeId', staff.map((s) => `<option value="${s.id}"${t && t.assigneeId === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')), { required: true }) +
      field('dueDate', 'Due date', input('dueDate', v('dueDate'), 'type="date"')) +
      `<div class="f wide" data-field="clientId"><label>Client (optional)</label><div data-client></div><div class="err" role="alert"></div></div>` +
      field('notes', 'Notes', textarea('notes', v('notes'), 'rows="3" maxlength="2000"'), { wide: true }),
    onSubmit: async (f) => {
      const body = { ...f, assigneeId: Number(f.assigneeId), clientId, requestId: t ? t.requestId : null };
      if (t) await put(`/api/staff/tasks/${t.id}`, body); else await post('/api/staff/tasks', body);
      toast('Work saved');
      reload();
    }
  });
  clientPicker($('#modal [data-client]'), { onPick: (c) => { clientId = c ? c.id : null; }, preset: t && t.clientId ? { id: t.clientId, name: t.clientName, city: '' } : null });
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
