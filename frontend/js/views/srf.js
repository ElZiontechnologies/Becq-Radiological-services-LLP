/*
 * Service Request (SRF): the list, and the form BECQ fills. Saved clients and their machines are offered as
 * choices; every field can also be typed by hand.
 */
import {
  $, $$, ApiError, PAGE_SIZE, badge, csrfToken, busy, debounce, empty, esc, field, fmtDate, formValues, get, input, modal, onClick, options, pageHead, pager, post, put, query, searchBox,
  table, textarea, toast, warning, MODALITIES
} from '../core.js';
import { drawPdf } from '../compliance/pdf.js';
import { clientPicker, go, load } from './shared.js';
import { markSaved, previewLines, studio } from './studio.js';
import { act, svg as SVG } from './srf-ui.js';
import { indianDay } from '../dmy.js';

const TONES = { SENT: 'amber', RECEIVED: 'amber', UNDER_REVIEW: 'blue', APPROVED: 'green', RETURNED: 'red' };
const STATUS = { DRAFT: 'Draft', SENT: 'Sent', RECEIVED: 'Signed received', UNDER_REVIEW: 'Under review', APPROVED: 'Approved', RETURNED: 'Returned', CANCELLED: 'Cancelled' };
const ACTIONS = { CREATE: 'Created', UPDATE: 'Edited', SEND: 'Sent to client', UPLOAD: 'Signed copy uploaded', REVIEW: 'Review started', APPROVE: 'Approved', RETURN: 'Returned', CANCEL: 'Cancelled' };
const CONFORMITY = 'As per AERB Protocol, laboratory always specify the statement of conformity.';
const RULE = 'Decision rule will be provided as per the tolerances given in AERB Test protocol.';
const CAPABILITY = [['AERB_APPROVAL', 'AERB approval'], ['QA_DXE', 'Person with QA-DXE'], ['NABL_SCOPE', 'Accreditation for the scope from NABL'],
  ['COMPETENT_PERSON', 'Competent person for testing'], ['SUITABLE_EQUIPMENT', 'Availability of suitable equipment'], ['ONSITE_TESTING', 'Testing at location requested by customer']];
/** QA frequency in months: the next QA of a machine falls due this many months after its test (server: DueCalculator). */
const FREQUENCIES = ['6 Months', '12 Months', '18 Months', '24 Months', '36 Months', '48 Months', '60 Months'];
const COLUMNS = [['type', 'Type of equipment'], ['make', 'Make'], ['model', 'Model'], ['serialNo', 'Serial no.'], ['qaFrequency', 'QA frequency'], ['remarks', 'Any other remarks']];

/* What can be done with a saved SRF, as one card in the side column: the mail to the client on top (it is the only way
   the SRF goes out), the PDF and Word copies as two file tiles, and Cancel / Delete as a quiet line at the foot. */
const dispatchCard = (id, srf) => {
  const n = Number(id);
  const resend = srf.status !== 'DRAFT';
  const mail = srf.canSend ? `<button type="button" class="srf-mail" data-send>
      <span class="srf-env" aria-hidden="true">${SVG('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path class="srf-flap" d="m3.5 6.5 8.5 6 8.5-6"/>')}
        <span class="srf-plane">${SVG('<path d="M21 3 10 14"/><path d="m21 3-6.5 18-3.5-7-7-3.5Z"/>')}</span></span>
      <span class="srf-mail-t"><b>${resend ? 'Mail it again' : 'Mail to client'}</b><small data-mail-to>${esc(srf.emails || 'Add the client email first')}</small></span>
      <span class="srf-go" aria-hidden="true">${SVG('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>')}</span></button>` : '';
  const docs = srf.status === 'DRAFT' ? `<div class="srf-docs">
      <button type="button" class="srf-doc pdf" data-preview-form><span class="srf-ext">PDF</span><span><b>Preview</b><small>As it is mailed</small></span></button>
      <a class="srf-doc word" href="/api/srf/${n}/word"><span class="srf-ext">DOC</span><span><b>Word copy</b><small>Download</small></span></a></div>` : '';
  const quiet = [
    srf.canCancel ? `<button type="button" class="srf-quiet" data-cancel-srf>${SVG('<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>')}Cancel this SRF</button>` : '',
    srf.canDelete ? `<button type="button" class="srf-quiet" data-delete-srf>${SVG('<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/>')}Delete SRF</button>` : ''
  ].filter(Boolean).join('');
  if (!mail && !docs && !quiet) return '';
  return `<div class="srf-actions srf-dock">${mail}${docs}${quiet ? `<div class="srf-quiet-row">${quiet}</div>` : ''}</div>`;
};

/**
 * The min and max of the SRF date box, as the server checks it: from the first of this month to today in India. A saved
 * SRF keeps its own date, so an older saved date stays allowed.
 */
function srfDateRange(saved) {
  const today = indianDay(new Date().toISOString());
  const earliest = today.slice(0, 8) + '01';
  return `min="${saved && saved < earliest ? saved : earliest}" max="${today}"`;
}

export function srfPage(box, { params, query: q }) {
  const [page] = params;
  // From a hospital's page: the new SRF starts with that hospital picked (its details, email and machines filled).
  if (page === 'new') {
    const machines = new Set(((q && q.get('machines')) || '').split(',').filter((x) => /^\d+$/.test(x)).map(Number));
    return load(box, () => formPage(box, null, /^\d+$/.test((q && q.get('client')) || '') ? q.get('client') : null, machines.size ? machines : null));
  }
  // Once the signed copy is in, the SRF opens on the page that checks it; #srf/<id>/form still opens the form itself.
  if (/^\d+$/.test(page || '')) return load(box, async () => {
    const srf = await get(`/api/srf/${page}`);
    return params[1] !== 'form' && REPLIED.includes(srf.status) ? replyPage(box, page, srf) : formPage(box, page, null, null, srf);
  });
  return load(box, () => listPage(box));
}

const REPLIED = ['RECEIVED', 'UNDER_REVIEW', 'APPROVED'];

/** The client's reply and what is done with it, and nothing else: no form, so none of its lists are fetched. */
function replyPage(box, id, srf) {
  const files = srf.replies || [];
  const shown = files.find((r) => r.current && !r.rejected) || files[0];
  const machines = (srf.equipment || []).length;
  const url = shown ? replyUrl(id, shown) : '';
  // After a review or approval the same file stays on screen: it is not fetched and converted again.
  const drawn = url ? $(`[data-file][data-url="${url}"].co-pdf`, box) : null;
  box.innerHTML = `<div class="sr-reply">${pageHead(`${esc(srf.srfNo)} · Client reply`,
    act({ art: 'form', title: 'Open the SRF form', href: `#srf/${Number(id)}/form` }))}
    <section class="sr-card sr-strip"><div class="sr-who">${badge(STATUS[srf.status] || srf.status, TONES[srf.status] || 'grey')}
      <b>${esc(srf.requesterName)}</b><span>${esc(srf.siteName)} · ${machines} machine${machines === 1 ? '' : 's'}</span></div>${steps(srf.status)}</section>
    <div class="sr-grid">
      <section class="sr-card sr-view">${shown ? `<div data-file data-url="${url}" class="sx-loading">${PREPARING}</div>` : '<p class="sub">No file has been received yet.</p>'}</section>
      <aside class="sr-dock">${repliesCard(id, srf)}</aside>
    </div></div>`;
  wireReply(box, id, srf, () => load(box, async () => replyPage(box, id, await get(`/api/srf/${id}`))));
  if (drawn) $('[data-file]', box).replaceWith(drawn);
  else if (shown) showFile($('[data-file]', box), url, shown.fileName);
}

const PREPARING = '<span class="sx-sheet" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span role="status">Preparing the document…</span>';

/** Where the SRF stands on the way from sent to approved. */
const steps = (status) => {
  const at = { RECEIVED: 1, UNDER_REVIEW: 2, APPROVED: 3 }[status] ?? 0;
  return `<ol class="sr-steps">${['Sent', 'Signed copy in', 'Review', 'Approved'].map((label, i) =>
    `<li class="${i < at || status === 'APPROVED' ? 'done' : i === at ? 'on' : ''}"${i === at ? ' aria-current="step"' : ''}><i>${i + 1}</i><span>${label}</span></li>`).join('')}</ol>`;
};

/** Draws a received file into the element: a photo as it is, a PDF or Word file page by page. */
async function showFile(viewer, url, name, dialog = null) {
  try {
    if (/\.(png|jpe?g)$/i.test(name)) {
      viewer.className = '';
      viewer.innerHTML = `<img class="co-image" src="${url}" alt="${esc(name)}">`;
      return;
    }
    // A Word file is turned into a PDF by the server, so it reads as it does in Word.
    const free = await drawPdf(viewer, /\.pdf$/i.test(name) ? url : `${url}/pdf`);
    if (!viewer.isConnected) free();
    else if (dialog) dialog.addEventListener('close', free);
    else window.addEventListener('hashchange', free, { once: true });
  } catch {
    viewer.className = 'sub';
    viewer.textContent = 'This file cannot be shown here. Use the download button.';
  }
}

// Runs every half minute until the element leaves the page.
function whileShown(element, run) {
  const timer = setInterval(() => (element.isConnected ? run() : clearInterval(timer)), 30000);
}

async function listPage(box) {
  const first = await get('/api/srf');
  const add = first.canEdit ? act({ art: 'check', title: 'Check replies', attrs: 'data-check' }) + act({ art: 'add', title: 'New SRF', tone: 'green', href: '#srf/new' }) : '';
  box.innerHTML = pageHead('Service Request', add) +
    `<div class="filters">${searchBox('Search SRF no., requester or test site  ( / )')}
      <select data-status aria-label="Status">${options(STATUS, '', 'All statuses')}</select></div><div data-left></div><div data-list></div>`;
  const list = $('[data-list]', box);
  let items = [];
  let page = 1;
  const draw = () => {
    if (!items.length) { list.innerHTML = empty('No SRF found'); return; }
    page = Math.min(Math.max(1, page), Math.ceil(items.length / PAGE_SIZE));
    const rows = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    list.innerHTML = `<div class="wide-list">${table(['SRF No.', 'Date', 'Requester', 'Test site', 'Status'], rows.map((s) => `<tr>
      <td class="nw"><a href="#srf/${s.id}"><b class="srf-no">${esc(s.srfNo)}</b></a></td><td class="nw">${fmtDate(s.srfDate)}</td><td>${esc(s.requesterName)}</td>
      <td>${esc(s.siteName)}</td><td>${badge(STATUS[s.status] || s.status, TONES[s.status] || 'grey')}</td></tr>`))}</div>` +
      pager({ total: items.length, pageSize: PAGE_SIZE, page });
    onClick(list, '[data-go]', (button) => { page = Number(button.dataset.go); draw(); });
  };
  const show = (r) => { items = r.items; draw(); };
  show(first);
  let asked = 0;
  const refresh = async () => {
    const mine = ++asked;
    try {
      const found = await get('/api/srf' + query({ q: $('[data-search]', box).value.trim(), status: $('[data-status]', box).value }));
      if (mine === asked) show(found);
    } catch (error) { toast(error.message, 'bad'); }
  };
  const check = $('[data-check]', box);
  if (check) check.addEventListener('click', () => busy(check, async () => {
    const r = await post('/api/srf/check-replies');
    toast(r.found ? `${r.found} reply file(s) received` : 'No new reply');
    $('[data-left]', box).innerHTML = r.left.map((why) => warning(why)).join('');
    await refresh();
  }));
  whileShown(list, refresh);
  const again = () => { page = 1; refresh(); };
  $('[data-search]', box).addEventListener('input', debounce(again));
  $('[data-status]', box).addEventListener('change', again);
}

const replyUrl = (id, reply) => `/api/srf/${Number(id)}/replies/${Number(reply.id)}`;

const repliesCard = (id, srf) => {
  const files = srf.replies || [];
  const approved = srf.status === 'APPROVED' ? `<div class="sr-done">${badge('Approved', 'green')}<span>${esc(srf.approvedBy || '')} · ${fmtDate(srf.approvedAt)}</span></div>` +
    (srf.requestId ? act({ art: 'form', title: `Request ${srf.requestNo}`, sub: 'Open the pending work', tone: 'green', big: true, href: `#service/${Number(srf.requestId)}` }) : '') : '';
  const returned = srf.status === 'RETURNED' && srf.returnReason ? warning('Returned: ' + srf.returnReason) : '';
  const actions = [
    srf.canApprove ? act({ art: 'approve', title: 'Approve', sub: 'Creates the pending work', tone: 'green', big: true, attrs: 'data-approve' }) : '',
    srf.canReview ? act({ art: 'review', title: 'Start review', sub: 'Mark it as being checked', tone: 'blue', big: true, attrs: 'data-review' }) : '',
    srf.canUpload ? act({ art: 'upload', title: 'Upload signed copy', sub: 'PDF, Word or photo', big: true, attrs: 'data-upload' }) + '<input type="file" data-upload-file accept=".pdf,.docx,.png,.jpg,.jpeg" hidden>' : '',
    srf.canReturn ? act({ art: 'back', title: 'Return', sub: 'Send it back with a reason', tone: 'red', big: true, attrs: 'data-return' }) : ''
  ].join('');
  if (!files.length && !approved && !returned && !actions) return '';
  return `<section class="sr-card sr-signed"><h3>Signed copy from the client</h3>${returned}
    ${files.map((r) => `<button type="button" class="sr-file" data-preview="${Number(r.id)}"><span class="sr-ext">${esc((/\.([a-z0-9]+)$/i.exec(r.fileName) || [0, 'file'])[1])}</span>
      <span class="sr-file-t"><b>${esc(r.fileName)}</b><small>${esc(r.from)} · ${fmtDate(r.receivedAt)}</small></span>${r.rejected ? badge('Rejected', 'red') : r.current ? '' : badge('Earlier', 'grey')}</button>`).join('')}
    ${approved}${actions ? `<div class="sr-acts">${actions}</div>` : ''}</section>`;
};

// Inside the form, so it takes the same column and width as the sections above it.
const historyCard = (srf) => (srf.history || []).length ? `<fieldset class="sr-history"><legend>History</legend><ol class="sr-trail wide">
  ${srf.history.map((h) => `<li class="h-${esc(h.action.toLowerCase())}"><b>${esc(ACTIONS[h.action] || h.action)}</b><span class="sub">${esc(h.by || '')} · ${fmtDate(h.at)}${h.requestNo ? ' · ' + esc(h.requestNo) : ''}</span>${h.reason ? `<p>${esc(h.reason)}</p>` : ''}</li>`).join('')}
  </ol></fieldset>` : '';

/** Sends the signed copy as a multipart form with the CSRF token. */
async function uploadSigned(id, file) {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await fetch(`/api/srf/${Number(id)}/signed-copy`, { method: 'POST', body: form, credentials: 'same-origin', headers: { Accept: 'application/json', 'X-XSRF-TOKEN': await csrfToken() } });
  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch (_) { /* no body */ }
    throw new ApiError(res.status, data);
  }
}

/** Opens a received file in a popup: a photo as it is, a PDF or Word file drawn page by page. */
async function showReply(url, name) {
  const dialog = document.createElement('dialog');
  dialog.className = 'co-dialog co-viewer srf-viewer';
  dialog.innerHTML = `<div class="co-preview"><div class="co-card-head"><h3>${esc(name)}</h3>
    <div class="co-actions">${act({ art: 'download', title: 'Download', tone: 'green', href: url, attrs: `download="${esc(name)}"` })}${act({ art: 'close', title: 'Close', attrs: 'data-close autofocus' })}</div></div>
    <div data-file class="sx-loading">${PREPARING}</div></div>`;
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  $('[data-close]', dialog).addEventListener('click', () => dialog.close());
  // Leaving the page must not leave the popup open over the next one.
  window.addEventListener('hashchange', () => dialog.close(), { once: true });
  dialog.showModal();
  await showFile($('[data-file]', dialog), url, name, dialog);
}

/** This module's dialogs carry its button styles. */
const srfModal = (options) => {
  modal(options);
  $('#modal').classList.add('srf-modal');
};

/** The buttons of the signed-copy card: open a file, review, approve, return, upload. */
function wireReply(box, id, srf, reload) {
  $$('[data-preview]', box).forEach((button) => button.addEventListener('click', () => busy(button, () => {
    const reply = srf.replies.find((r) => r.id === Number(button.dataset.preview));
    return showReply(replyUrl(id, reply), reply.fileName);
  })));

  const review = $('[data-review]', box);
  if (review) review.addEventListener('click', () => busy(review, async () => {
    await post(`/api/srf/${id}/review`);
    toast('Review started');
    reload();
  }));

  const approve = $('[data-approve]', box);
  if (approve) approve.addEventListener('click', () => srfModal({
    title: 'Approve SRF', submit: 'Approve',
    body: `<p class="sub">A request is created for the ${(srf.equipment || []).length} machine(s) on this form.</p>`,
    onSubmit: async () => {
      const r = await post(`/api/srf/${id}/approve`);
      toast(`Request ${r.requestNo} created`);
      reload();
    }
  }));

  const giveBack = $('[data-return]', box);
  if (giveBack) giveBack.addEventListener('click', () => srfModal({
    title: 'Return SRF', submit: 'Return', danger: true,
    body: field('reason', 'Reason', textarea('reason', '', 'rows="3" maxlength="500"'), { required: true }),
    onSubmit: async (v) => {
      await post(`/api/srf/${id}/return`, { reason: v.reason });
      toast('SRF returned');
      reload();
    }
  }));

  const uploadButton = $('[data-upload]', box);
  if (uploadButton) {
    const picker = $('[data-upload-file]', box);
    uploadButton.addEventListener('click', () => picker.click());
    picker.addEventListener('change', () => {
      const file = picker.files[0];
      if (!file) return;
      busy(uploadButton, async () => {
        await uploadSigned(id, file);
        toast('Signed copy added');
        reload();
      });
    });
  }
}

// The saved SRF is what gets attached; changes still on the screen are not.
async function sendDialog(id, sent, unconfirmed = []) {
  const draft = await get(`/api/srf/${id}/email`);
  srfModal({
    title: 'Send to client', submit: 'Send mail',
    body: (draft.configured ? '' : warning('Email is not set up on the server yet.')) +
      (unconfirmed.length ? warning(`Not ticked in the capability checklist, so the SRF says No: ${unconfirmed.join(', ')}.`) : '') +
      field('to', 'To', input('to', draft.to, 'maxlength="600"'), { required: true }) +
      field('subject', 'Subject', input('subject', draft.subject, 'maxlength="200"'), { required: true }) +
      field('body', 'Message', textarea('body', draft.body, 'rows="10" maxlength="4000"'), { required: true, hint: 'The saved SRF is attached as a Word document' }),
    onSubmit: async (v) => {
      const r = await post(`/api/srf/${id}/send`, v);
      toast(`${r.srfNo} sent`);
      sent();
    }
  });
}

/** The QA frequency as a dropdown like the others in the app; a saved value that is not in the list (such as "2 Years") stays chosen. */
const frequencySelect = (value) => `<select data-col="qaFrequency" aria-label="QA frequency"><option value="">Choose</option>${
  [...new Set([...FREQUENCIES, ...(value ? [value] : [])])].map((f) => `<option${f === value ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select>`;

/** Puts a value in a cell of a machine row; a dropdown gets the option first if it does not have it. */
function setCell(cell, value) {
  if (cell.tagName === 'SELECT' && ![...cell.options].some((o) => o.value === value)) cell.add(new Option(value, value));
  cell.value = value;
}

const rowOf = (m) => ({ type: MODALITIES[m.modality] || m.modality, make: m.make, model: m.model, serialNo: m.serialNo,
  qaFrequency: m.qaFrequencyMonths ? `${m.qaFrequencyMonths} Months` : '' });

const addressOf = (c) => [c.address, c.city, c.district, [c.state, c.pin].filter(Boolean).join(' - ')].filter(Boolean).join(', ');

async function formPage(box, id, presetClient = null, presetMachines = null, loaded = null) {
  const srf = loaded || (id ? await get(`/api/srf/${id}`) : await get('/api/srf/defaults'));
  // Only an active hospital is offered; another one (or one not found) just leaves the picker empty.
  const preset = presetClient ? await get(`/api/clients/${encodeURIComponent(presetClient)}`).then((c) => (c.active ? c : null)).catch(() => null) : null;
  const editable = id ? srf.canEdit : true;
  const saved = Object.fromEntries((srf.capability || []).map((c) => [c.item, c]));
  const party = (key, title) => `<fieldset><legend>${title}</legend>
    ${field(key + 'Name', 'Name', input(key + 'Name', srf[key + 'Name'] || '', 'maxlength="200"'), { required: true, wide: true })}
    ${field(key + 'Address', 'Address', textarea(key + 'Address', srf[key + 'Address'] || '', 'rows="3" maxlength="600"'), { required: true, wide: true })}</fieldset>`;

  // What can be done with the saved SRF, the warnings and the client's reply sit in the studio's side column.
  const actions = id ? dispatchCard(id, srf) : '';
  box.innerHTML = `<div class="srf-side" data-srf-side>${actions}` +
    (editable ? '' : warning(srf.status === 'CANCELLED' ? 'This SRF is cancelled.' : 'This SRF can only be viewed.')) +
    (editable && id && srf.status !== 'DRAFT' ? warning('This SRF has been sent. If you change and save it, send it to the client again.') : '') +
    repliesCard(id, srf) + '</div>' +
    `<form class="form crm-form" novalidate>
      <fieldset><legend>Request</legend>
        ${editable ? '<div class="f wide"><label>Hospital</label><div data-pick></div><div class="hint">Fills the details, email and machines from the client record. Or type them below.</div></div>' : ''}
        ${field('srfNo', 'SRF No.', input('srfNo', srf.srfNo, id || !srf.canNumber ? 'disabled' : 'maxlength="30"'))}
        ${field('srfDate', 'SRF date', input('srfDate', srf.srfDate, 'type="date" ' + srfDateRange(srf.srfDate)), { required: true })}
        ${field('emails', 'Client email', input('emails', srf.emails || '', 'maxlength="600" list="srf-emails"'), { required: true, hint: 'Separate more than one with a comma' })}<datalist id="srf-emails"></datalist>
      </fieldset>
      ${party('requester', 'Requester name and address')}${party('site', 'QA test to be conducted at')}
      <fieldset><legend>Equipment</legend><div class="f wide" data-field="equipment">
        <div class="tbl-wrap"><table class="tbl srf-eq no-ticks"><thead><tr>${editable ? '<th class="srf-pick"><input type="checkbox" data-eq-all aria-label="Include every machine"></th>' : ''}${COLUMNS.map(([, label]) => `<th>${label}</th>`).join('')}<th></th></tr></thead><tbody data-rows></tbody></table></div>
        <div class="err" role="alert"></div>${editable ? '<div class="hint">Tick the machines this SRF is for. Only the ticked ones are saved and printed.</div>' + act({ art: 'add', title: 'Add machine', attrs: 'data-add' }) : ''}
        <datalist id="srf-type">${Object.values(MODALITIES).map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
        <datalist id="srf-make"></datalist><datalist id="srf-model"></datalist><datalist id="srf-serialNo"></datalist></div></fieldset>
      <fieldset><legend>Statements</legend>
        ${field('conformityText', 'Statement of conformity', textarea('conformityText', srf.conformityText ?? (id ? '' : CONFORMITY), 'rows="2" maxlength="1000"'), { wide: true })}
        ${field('decisionRule', 'Decision rule', textarea('decisionRule', srf.decisionRule ?? (id ? '' : RULE), 'rows="2" maxlength="1000"'), { wide: true })}</fieldset>
      <fieldset><legend>Evaluation of capability and resources</legend><div class="srf-cap wide">
        ${CAPABILITY.map(([key, label]) => `<div data-cap="${key}"><label class="tick"><input type="checkbox" ${saved[key]?.yes ? 'checked' : ''}> ${label}</label>
          <input type="text" maxlength="120" aria-label="Remark for ${label}" placeholder="Remark" value="${esc((saved[key] && saved[key].remark) || '')}"></div>`).join('')}</div></fieldset>
      ${id ? historyCard(srf) : ''}
      <div class="form-actions">${act({ art: 'close', title: editable ? 'Cancel' : 'Close', href: '#srf' })}${editable ? act({ art: 'save', title: 'Save draft', tone: 'green', attrs: 'type="submit" data-save' }) : ''}</div></form>`;

  // A sent form is watched for the client's reply.
  const watched = $('form', box);
  // Typing that is not saved yet is neither lost to a reload nor left out of a mail unnoticed.
  let dirty = false;
  ['input', 'change'].forEach((type) => watched.addEventListener(type, () => { dirty = true; }));
  watched.addEventListener('click', (e) => { if (e.target.closest('[data-add], [data-remove]')) dirty = true; }, true);
  if (srf.status === 'SENT' || srf.status === 'RETURNED') {
    whileShown(watched, async () => {
      const now = await get(`/api/srf/${id}`).catch(() => null);
      if (now && now.status !== srf.status && !dirty && watched.isConnected) load(box, async () => (REPLIED.includes(now.status) ? replyPage(box, id, now) : formPage(box, id, null, null, now)));
    });
  }

  const previewForm = $('[data-preview-form]', box);
  if (previewForm) previewForm.addEventListener('click', () => busy(previewForm, () =>
    showReply(`/api/srf/${Number(id)}/pdf`, `${String(srf.srfNo).replace(/[^A-Za-z0-9-]/g, '-')}.pdf`)));

  wireReply(box, id, srf, () => load(box, () => formPage(box, id)));

  const send = $('[data-send]', box);
  // The mail button names who it goes to, as the email field is typed.
  const mailTo = $('[data-mail-to]', box);
  const emails = $('[name="emails"]', box);
  if (mailTo && emails) emails.addEventListener('input', () => { mailTo.textContent = emails.value.trim() || 'Add the client email first'; });
  if (send) send.addEventListener('click', () => {
    if (dirty) { toast('Save your changes first; the mail carries the saved SRF', 'bad'); return; }
    const unconfirmed = CAPABILITY.filter(([key]) => !$(`[data-cap="${key}"] input[type="checkbox"]`, box).checked).map(([, label]) => label);
    busy(send, () => sendDialog(id, () => load(box, () => formPage(box, id)), unconfirmed));
  });

  // Both are asked about first, as neither can be undone.
  const confirmThen = (button, title, text, path, done, after = () => load(box, () => formPage(box, id))) => button && button.addEventListener('click', () => srfModal({
    title, submit: title, danger: true, body: `<p class="sub">${text}</p>`,
    onSubmit: async () => {
      await post(`/api/srf/${id}/${path}`);
      toast(done);
      after();
    }
  }));
  confirmThen($('[data-cancel-srf]', box), 'Cancel SRF', 'It stays in the list as Cancelled and can no longer be edited or sent.', 'cancel', 'SRF cancelled');
  confirmThen($('[data-delete-srf]', box), 'Delete SRF', 'The SRF and any files received for it are removed for good.', 'delete', 'SRF deleted', () => go('srf'));

  const form = $('form', box);
  const rows = $('[data-rows]', form);
  let machines = [];

  const rowsTicked = () => $$('[data-eq-pick]', rows);
  const syncAll = () => {
    const all = $('[data-eq-all]', form);
    if (!all) return;
    const on = rowsTicked().filter((b) => b.checked).length;
    all.checked = on > 0 && on === rowsTicked().length;
    all.indeterminate = on > 0 && on < rowsTicked().length;
  };
  const addRow = (e = {}, ticked = true) => {
    const tr = document.createElement('tr');
    tr.innerHTML = (editable ? `<td class="srf-pick"><input type="checkbox" data-eq-pick aria-label="Include this machine"${ticked ? ' checked' : ''}></td>` : '') + COLUMNS.map(([key, label]) => `<td>${key === 'qaFrequency' ? frequencySelect(e[key] || '') : `<input data-col="${key}" list="srf-${key}" aria-label="${label}" value="${esc(e[key] || '')}">`}</td>`).join('') +
      `<td>${editable ? '<button type="button" class="btn sm quiet" data-remove aria-label="Remove machine">✕</button>' : ''}</td>`;
    rows.append(tr);
    tr.classList.toggle('srf-off', !ticked);
    syncAll();
    // Picking a registered serial number fills the rest of the row.
    $('[data-col="serialNo"]', tr).addEventListener('change', async (ev) => {
      const found = machines.find((x) => x.serialNo === ev.target.value);
      if (!found) return;
      // The list leaves some details out, so the machine itself is read.
      let m;
      try { m = await get(`/api/equipment/${found.id}`); } catch (error) { toast(error.message, 'bad'); return; }
      Object.entries(rowOf(m)).forEach(([k, v]) => { if (v) setCell($(`[data-col="${k}"]`, tr), v); });
    });
  };
  (srf.equipment || [{}]).forEach((machine) => addRow(machine, true));

  // The same full-page form as a client, a machine or a request: sections on the left, a live preview on the right.
  const machinesOn = () => (editable ? rowsTicked().filter((b) => b.checked).length : $$('tr', rows).length);
  const refreshPreview = studio(box, {
    eyebrow: 'SRF',
    title: id ? srf.srfNo : 'New SRF',
    back: '#srf',
    side: $('[data-srf-side]', box),
    preview: () => {
      const el = form.elements;
      const on = machinesOn();
      return `<div class="pv-head"><span class="pv-mark">${on}</span>${id ? badge(STATUS[srf.status] || srf.status, TONES[srf.status] || 'grey') : badge('Draft', 'grey')}</div>
        <b class="pv-name">${esc(el.requesterName.value || 'Requester')}</b><span class="pv-sub">${esc(el.srfNo.value)}${el.srfDate.value ? ' · ' + fmtDate(el.srfDate.value) : ''}</span>
        ${previewLines([['Test site', el.siteName.value], ['Email', el.emails.value], ['Machines', on ? `${on} on this SRF` : '']])}`;
    }
  });

  if (!editable) {
    $$('input, textarea, select', form).forEach((el) => { el.disabled = true; });
    return;
  }
  $('[data-add]', form).addEventListener('click', () => { addRow(); refreshPreview(); });
  rows.addEventListener('click', (e) => { const b = e.target.closest('[data-remove]'); if (b) { b.closest('tr').remove(); syncAll(); refreshPreview(); } });
  rows.addEventListener('change', (e) => {
    if (!e.target.matches('[data-eq-pick]')) return;
    e.target.closest('tr').classList.toggle('srf-off', !e.target.checked);
    syncAll();
  });
  $('[data-eq-all]', form).addEventListener('change', (e) => {
    rowsTicked().forEach((b) => { b.checked = e.target.checked; b.closest('tr').classList.toggle('srf-off', !b.checked); });
    syncAll();
  });

  const offer = (list, values) => { $('#' + list, form).innerHTML = [...new Set(values.filter(Boolean))].map((v) => `<option value="${esc(v)}">`).join(''); };
  let clientId = srf.clientId || null;
  const holder = $('[data-pick]', form);
  const fill = async (picked) => {
      if (!picked) return;
      try {
        const c = await get(`/api/clients/${picked.id}`);
        clientId = c.id;
        ['requester', 'site'].forEach((key) => {
          form.elements[key + 'Name'].value = c.name;
          form.elements[key + 'Address'].value = addressOf(c);
        });
        const mails = [c.email, ...(c.contacts || []).map((x) => x.email)].filter(Boolean);
        offer('srf-emails', mails);
        form.elements.emails.value = mails[0] || '';
        form.elements.srfNo.value = c.srfNo || (await get('/api/srf/number' + query({ clientId: c.id }))).srfNo;
        form.elements.srfNo.disabled = true;
        machines = (await get('/api/equipment' + query({ clientId: c.id }))).items.filter((m) => m.status !== 'DECOMMISSIONED');
        ['make', 'model', 'serialNo'].forEach((k) => offer('srf-' + k, machines.map((m) => m[k])));
        // The list leaves some details out, so each machine is read. Machines chosen before opening the form come first.
        const only = presetMachines && machines.filter((m) => presetMachines.has(m.id));
        presetMachines = null;
        const full = await Promise.all((only && only.length ? only : machines.slice(0, 50)).map((m) => get(`/api/equipment/${m.id}`)));
        if (clientId !== c.id) return;
        rows.replaceChildren();
        // The hospital's machines come in unticked: the person picks which ones this SRF is for.
        (full.length ? full.map(rowOf) : [{}]).forEach((machine) => addRow(machine, !full.length));
        refreshPreview();
      } catch (error) { toast(error.message, 'bad'); }
  };
  clientPicker(holder, { onPick: fill, preset });
  if (preset) fill(preset);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const body = {
      ...formValues(form), version: srf.version || null, clientId,
      equipment: $$('tr', rows).filter((tr) => $('[data-eq-pick]', tr).checked).map((tr) => Object.fromEntries(COLUMNS.map(([k]) => [k, $(`[data-col="${k}"]`, tr).value.trim()]))),
      capability: $$('[data-cap]', form).map((d) => ({ item: d.dataset.cap, yes: $('[type=checkbox]', d).checked, remark: $('[type=text]', d).value.trim() }))
    };
    busy($('[data-save]', form), async () => {
      const r = id ? await put(`/api/srf/${id}`, body) : await post('/api/srf', body);
      markSaved(form);
      toast(`${r.srfNo} saved as draft`);
      if (id) load(box, () => formPage(box, id));
      else go(`srf/${r.id}`);
    }, form);
  });
}
