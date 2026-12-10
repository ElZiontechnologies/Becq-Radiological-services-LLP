/*
 * Service Request (SRF): the list, and the form BECQ fills. Saved clients and their machines are offered as
 * choices; every field can also be typed by hand.
 */
import {
  $, $$, badge, busy, debounce, empty, esc, field, fmtDate, formValues, get, input, modal, options, pageHead, post, put, query,
  table, textarea, toast, warning, MODALITIES
} from '../core.js';
import { clientPicker, go, load } from './shared.js';

const STATUS = { DRAFT: 'Draft', SENT: 'Sent', VIEWED: 'Viewed', RECEIVED: 'Reply received', SIGNED: 'Verified', REJECTED: 'Rejected', EXPIRED: 'Expired', CANCELLED: 'Cancelled' };
const CONFORMITY = 'As per AERB Protocol, laboratory always specify the statement of conformity.';
const RULE = 'Decision rule will be provided as per the tolerances given in AERB Test protocol.';
const CAPABILITY = [['AERB_APPROVAL', 'AERB approval'], ['QA_DXE', 'Person with QA-DXE'], ['NABL_SCOPE', 'Accreditation for the scope from NABL'],
  ['COMPETENT_PERSON', 'Competent person for testing'], ['SUITABLE_EQUIPMENT', 'Availability of suitable equipment'], ['ONSITE_TESTING', 'Testing at location requested by customer']];
const FREQUENCIES = ['1 Year', '2 Years', '3 Years', '5 Years'];
const COLUMNS = [['type', 'Type of equipment'], ['make', 'Make'], ['model', 'Model'], ['serialNo', 'Serial no.'], ['qaFrequency', 'QA frequency'], ['remarks', 'Any other remarks']];

const pdfLink = (id, label) => `<a class="btn sm" href="/api/srf/${Number(id)}/pdf" target="_blank" rel="noopener">${label}</a>`;

export function srfPage(box, { params }) {
  const [page] = params;
  if (page === 'new') return load(box, () => formPage(box, null));
  if (/^\d+$/.test(page || '')) return load(box, () => formPage(box, page));
  return load(box, () => listPage(box));
}

// Runs every half minute until the element leaves the page.
function whileShown(element, run) {
  const timer = setInterval(() => (element.isConnected ? run() : clearInterval(timer)), 30000);
}

async function listPage(box) {
  const first = await get('/api/srf');
  const add = first.canEdit ? '<button type="button" class="btn" data-check>Check replies</button> <a class="btn pri" href="#srf/new">+ New SRF</a>' : '';
  box.innerHTML = pageHead('Service Request', add) +
    `<div class="filters"><input type="search" data-q placeholder="Search SRF no., requester or test site" aria-label="Search">
      <select data-status aria-label="Status">${options(STATUS, '', 'All statuses')}</select></div><div data-list></div>`;
  const list = $('[data-list]', box);
  const draw = ({ items }) => {
    list.innerHTML = items.length ? table(['SRF No.', 'Date', 'Requester', 'Test site', 'Status', 'PDF'], items.map((s) => `<tr>
      <td><a href="#srf/${s.id}"><b>${esc(s.srfNo)}</b></a></td><td>${fmtDate(s.srfDate)}</td><td>${esc(s.requesterName)}</td>
      <td>${esc(s.siteName)}</td><td>${badge(STATUS[s.status] || s.status, s.status === 'SIGNED' ? 'green' : 'grey')}</td><td>${pdfLink(s.id, 'Preview')}</td></tr>`)) : empty('No SRF found');
  };
  draw(first);
  let asked = 0;
  const refresh = async () => {
    const mine = ++asked;
    try {
      const found = await get('/api/srf' + query({ q: $('[data-q]', box).value.trim(), status: $('[data-status]', box).value }));
      if (mine === asked) draw(found);
    } catch (error) { toast(error.message, 'bad'); }
  };
  const check = $('[data-check]', box);
  if (check) check.addEventListener('click', () => busy(check, async () => {
    const r = await post('/api/srf/check-replies');
    toast(r.found ? `${r.found} reply file(s) received` : 'No new reply');
    await refresh();
  }));
  whileShown(list, refresh);
  $('[data-q]', box).addEventListener('input', debounce(refresh));
  $('[data-status]', box).addEventListener('change', refresh);
}

const repliesCard = (id, srf) => (srf.replies || []).length ? `<section class="srf-card"><h3>Signed copy from the client</h3>
  ${srf.replies.map((r) => `<p><a href="/api/srf/${Number(id)}/replies/${Number(r.id)}" target="_blank" rel="noopener"><b>${esc(r.fileName)}</b></a> · ${esc(r.from)} · ${fmtDate(r.receivedAt)}</p>`).join('')}
  ${srf.canVerify ? '<p><button type="button" class="btn pri" data-verify>Verify</button></p>' : ''}</section>` : '';

// The saved SRF is what gets attached; changes still on the screen are not.
async function sendDialog(id, sent) {
  const draft = await get(`/api/srf/${id}/email`);
  modal({
    title: 'Send to client', submit: 'Send mail',
    body: (draft.configured ? '' : warning('Email is not set up on the server yet.')) +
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

const rowOf = (m) => ({ type: MODALITIES[m.modality] || m.modality, make: m.make, model: m.model, serialNo: m.serialNo,
  qaFrequency: FREQUENCIES.find((f) => parseInt(f, 10) * 12 === m.qaFrequencyMonths) });

const addressOf = (c) => [c.address, c.city, c.district, [c.state, c.pin].filter(Boolean).join(' - ')].filter(Boolean).join(', ');

async function formPage(box, id) {
  const srf = id ? await get(`/api/srf/${id}`) : await get('/api/srf/defaults');
  const editable = id ? srf.canEdit : true;
  const saved = Object.fromEntries((srf.capability || []).map((c) => [c.item, c]));
  const party = (key, title) => `<section class="srf-card"><h3>${title}</h3>
    ${field(key + 'Name', 'Name', input(key + 'Name', srf[key + 'Name'] || '', 'maxlength="200"'), { required: true })}
    ${field(key + 'Address', 'Address', textarea(key + 'Address', srf[key + 'Address'] || '', 'rows="3" maxlength="600"'), { required: true })}</section>`;

  box.innerHTML = pageHead(id ? esc(srf.srfNo) : 'New SRF', id ? pdfLink(id, 'Preview PDF') + ` <a class="btn sm" href="/api/srf/${Number(id)}/word">Download Word</a>` + (srf.canSend ? ' <button type="button" class="btn sm pri" data-send>Send to client</button>' : '') : '') +
    (editable ? '' : warning('This SRF can only be viewed.')) + repliesCard(id, srf) +
    `<form class="srf-form" novalidate>
      <section class="srf-card srf-two">
        ${field('srfNo', 'SRF No.', input('srfNo', srf.srfNo, id || !srf.canNumber ? 'disabled' : 'maxlength="30"'))}
        ${field('srfDate', 'SRF date', input('srfDate', srf.srfDate, 'type="date"'), { required: true })}
      </section>
      ${editable ? '<section class="srf-card"><div class="f"><label>Hospital</label><div data-pick></div><div class="hint">Fills the details, email and machines from the client record. Or type them below.</div></div></section>' : ''}
      <div class="srf-two">${party('requester', 'Requester name and address')}${party('site', 'QA test to be conducted at')}</div>
      <section class="srf-card">${field('emails', 'Client email', input('emails', srf.emails || '', 'maxlength="600" list="srf-emails"'), { required: true, hint: 'Separate more than one with a comma' })}<datalist id="srf-emails"></datalist></section>
      <section class="srf-card" data-field="equipment"><h3>Equipment</h3>
        <div class="tbl-wrap"><table class="tbl srf-eq"><thead><tr>${COLUMNS.map(([, label]) => `<th>${label}</th>`).join('')}<th></th></tr></thead><tbody data-rows></tbody></table></div>
        <div class="err" role="alert"></div>${editable ? '<button type="button" class="btn sm" data-add>+ Add machine</button>' : ''}
        <datalist id="srf-type">${Object.values(MODALITIES).map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
        <datalist id="srf-qaFrequency">${FREQUENCIES.map((f) => `<option value="${f}">`).join('')}</datalist>
        <datalist id="srf-make"></datalist><datalist id="srf-model"></datalist><datalist id="srf-serialNo"></datalist></section>
      <section class="srf-card">
        ${field('conformityText', 'Statement of conformity', textarea('conformityText', srf.conformityText ?? (id ? '' : CONFORMITY), 'rows="2" maxlength="1000"'))}
        ${field('decisionRule', 'Decision rule', textarea('decisionRule', srf.decisionRule ?? (id ? '' : RULE), 'rows="2" maxlength="1000"'))}</section>
      <section class="srf-card"><h3>Evaluation of capability and resources</h3><div class="srf-cap">
        ${CAPABILITY.map(([key, label]) => `<div data-cap="${key}"><label class="check"><input type="checkbox" ${(saved[key] ? saved[key].yes : !id) ? 'checked' : ''}> ${label}</label>
          <input type="text" maxlength="120" aria-label="Remark for ${label}" placeholder="Remark" value="${esc((saved[key] && saved[key].remark) || '')}"></div>`).join('')}</div></section>
      <div class="form-actions"><a class="btn" href="#srf">${editable ? 'Cancel' : 'Close'}</a>${editable ? '<button class="btn pri">Save draft</button>' : ''}</div></form>`;

  // A sent form is watched for the client's reply.
  if (srf.status === 'SENT') {
    whileShown(form, async () => {
      const now = await get(`/api/srf/${id}`).catch(() => null);
      if (now && now.status !== 'SENT' && form.isConnected) load(box, () => formPage(box, id));
    });
  }

  const verify = $('[data-verify]', box);
  if (verify) verify.addEventListener('click', () => busy(verify, async () => {
    await post(`/api/srf/${id}/verify`);
    toast('Signed copy verified');
    load(box, () => formPage(box, id));
  }));

  const send = $('[data-send]', box);
  if (send) send.addEventListener('click', () => busy(send, () => sendDialog(id, () => load(box, () => formPage(box, id)))));

  const form = $('form', box);
  const rows = $('[data-rows]', form);
  let machines = [];

  const addRow = (e = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = COLUMNS.map(([key, label]) => `<td><input data-col="${key}" list="srf-${key}" aria-label="${label}" value="${esc(e[key] || '')}"></td>`).join('') +
      `<td>${editable ? '<button type="button" class="btn sm quiet" data-remove aria-label="Remove machine">✕</button>' : ''}</td>`;
    rows.append(tr);
    // Picking a registered serial number fills the rest of the row.
    $('[data-col="serialNo"]', tr).addEventListener('change', async (ev) => {
      const found = machines.find((x) => x.serialNo === ev.target.value);
      if (!found) return;
      // The list leaves some details out, so the machine itself is read.
      let m;
      try { m = await get(`/api/equipment/${found.id}`); } catch (error) { toast(error.message, 'bad'); return; }
      Object.entries(rowOf(m)).forEach(([k, v]) => { if (v) $(`[data-col="${k}"]`, tr).value = v; });
    });
  };
  (srf.equipment || [{}]).forEach(addRow);

  if (!editable) {
    $$('input, textarea, select', form).forEach((el) => { el.disabled = true; });
    return;
  }
  $('[data-add]', form).addEventListener('click', () => addRow());
  rows.addEventListener('click', (e) => { const b = e.target.closest('[data-remove]'); if (b) b.closest('tr').remove(); });

  const offer = (list, values) => { $('#' + list, form).innerHTML = [...new Set(values.filter(Boolean))].map((v) => `<option value="${esc(v)}">`).join(''); };
  let clientId = srf.clientId || null;
  const holder = $('[data-pick]', form);
  clientPicker(holder, {
    onPick: async (picked) => {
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
        form.elements.srfNo.value = c.srfNo || 'Given on save';
        form.elements.srfNo.disabled = true;
        machines = (await get('/api/equipment' + query({ clientId: c.id }))).items.filter((m) => m.status !== 'DECOMMISSIONED');
        ['make', 'model', 'serialNo'].forEach((k) => offer('srf-' + k, machines.map((m) => m[k])));
        // The list leaves some details out, so each machine is read.
        const full = await Promise.all(machines.slice(0, 50).map((m) => get(`/api/equipment/${m.id}`)));
        if (clientId !== c.id) return;
        rows.replaceChildren();
        (full.length ? full.map(rowOf) : [{}]).forEach(addRow);
      } catch (error) { toast(error.message, 'bad'); }
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const body = {
      ...formValues(form), version: srf.version || null, clientId,
      equipment: $$('tr', rows).map((tr) => Object.fromEntries(COLUMNS.map(([k]) => [k, $(`[data-col="${k}"]`, tr).value.trim()]))),
      capability: $$('[data-cap]', form).map((d) => ({ item: d.dataset.cap, yes: $('[type=checkbox]', d).checked, remark: $('[type=text]', d).value.trim() }))
    };
    busy($('.btn.pri', form), async () => {
      const r = id ? await put(`/api/srf/${id}`, body) : await post('/api/srf', body);
      toast(`${r.srfNo} saved as draft`);
      if (id) load(box, () => formPage(box, id));
      else go(`srf/${r.id}`);
    }, form);
  });
}
