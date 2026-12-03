/*
 * Accounts (PRD 12): GST invoices on a Swipe-style form, receipts with TDS, outstanding with ageing, the monthly GST
 * summary and BECQ's invoice details. The server works out every figure; the form only previews them.
 */
import {
  $, $$, ApiError, api, badge, busy, empty, esc, field, fmtDate, get, input, modal, onClick,
  options, pageHead, post, printHtml, put, query, reasonField, requireReason, select, table, textarea, toast, today, debounce
} from '../core.js';
import { amountInWords, invoiceTotals, rupees } from '../money.js';
import { clientPicker, go, load } from './shared.js';

export function accountsPage(box, { params, query: q }) {
  const [page, id, sub] = params;
  if (page === 'new') return load(box, () => invoiceForm(box, null, q));
  if (page === 'invoice' && id && sub === 'edit') return load(box, () => invoiceForm(box, id, q));
  if (page === 'invoice' && id) return load(box, () => invoicePage(box, id, q));
  if (page === 'outstanding') return load(box, () => outstandingPage(box));
  if (page === 'gst') return load(box, () => gstPage(box, q));
  if (page === 'company') return load(box, () => companyPage(box));
  return load(box, () => listPage(box, q));
}

const TABS = [['', 'Invoices'], ['outstanding', 'Outstanding'], ['gst', 'GST Summary'], ['company', 'Company Details']];
const tabs = (current) => `<div class="tabs acc-tabs">${TABS.map(([key, label]) => `<a class="${key === current ? 'on' : ''}" href="#accounts${key ? '/' + key : ''}">${label}</a>`).join('')}</div>`;

const PAYMENT = {
  DRAFT: ['Draft', 'grey'], UNPAID: ['Unpaid', 'blue'], PART_PAID: ['Part paid', 'amber'], PAID: ['Paid', 'green'],
  OVERDUE: ['Overdue', 'red'], CANCELLED: ['Cancelled', 'grey']
};
const paymentBadge = (status) => badge(...(PAYMENT[status] || [status, 'grey']));
const MODES = { UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CASH: 'Cash' };
const num = (value) => value === null || value === undefined || value === '' ? null : Number(value);
const createButton = (canManage) => canManage ? '<a class="btn pri" href="#accounts/new" data-new>+ Create Invoice</a>' : '';

/** DELETE through the same error handling as the other calls. */
async function remove(path) {
  const r = await api(path, { method: 'DELETE' });
  if (!r.ok) throw new ApiError(r.status, r.data);
  return r.data;
}

/* ---------- Invoice list ---------- */

async function listPage(box, q) {
  const status = ['DRAFT', 'ISSUED', 'CANCELLED'].includes(q.get('status')) ? q.get('status') : '';
  const clientId = /^\d+$/.test(q.get('client') || '') ? q.get('client') : '';
  const first = await get('/api/accounts/invoices' + query({ status, clientId }));
  const link = (s) => '#accounts' + query({ status: s, client: clientId });
  box.innerHTML = pageHead('Invoices', createButton(first.canManage)) + tabs('') +
    `<div class="filters"><span class="toggle">${[['', 'All'], ['DRAFT', 'Drafts'], ['ISSUED', 'Issued'], ['CANCELLED', 'Cancelled']]
      .map(([s, label]) => `<a class="${s === status ? 'on' : ''}" href="${link(s)}">${label}</a>`).join('')}</span>
      <input type="search" data-search placeholder="Search invoice no., client or request ID" aria-label="Search invoices">
      ${clientId ? '<a class="btn sm" href="#accounts">Show every client</a>' : ''}</div><div class="acc-list" data-list></div>`;
  const list = $('[data-list]', box);
  const draw = ({ items }) => {
    list.innerHTML = items.length ? table(['Invoice No', 'Date', 'Client Name', 'Request ID', 'Total', 'Balance', 'Status'], items.map((i) => `<tr>
      <td><a href="#accounts/invoice/${i.id}"><b>${esc(i.invoiceNo || 'Draft')}</b></a></td><td>${fmtDate(i.invoiceDate)}</td>
      <td><a href="#accounts/invoice/${i.id}">${esc(i.clientName)}</a><small>${esc(i.clientCity)}</small></td><td>${esc(i.requestNo || '–')}</td>
      <td class="num">${rupees(i.total)}</td><td class="num">${i.status === 'ISSUED' ? rupees(i.balance) : '–'}</td><td>${paymentBadge(i.paymentStatus)}</td></tr>`))
      : empty('No invoices yet', first.canManage ? '<a class="btn" href="#accounts/new">+ Create Invoice</a>' : '');
  };
  draw(first);
  const search = $('[data-search]', box);
  let asked = 0;
  search.addEventListener('input', debounce(() => {
    const mine = ++asked;
    load(list, async () => {
      const found = await get('/api/accounts/invoices' + query({ status, clientId, q: search.value.trim() }));
      if (mine === asked) draw(found);
    }, 3);
  }));
}

/* ---------- Invoice form (Swipe-style) ---------- */

const lineRow = (l = {}) => `<tr data-line>
  <td><input data-k="description" value="${esc(l.description || '')}" maxlength="300" aria-label="Description" placeholder="Service or item">${l.equipmentId ? `<input type="hidden" data-k="equipmentId" value="${esc(l.equipmentId)}">` : ''}</td>
  <td><input data-k="sacCode" value="${esc(l.sacCode || '')}" maxlength="8" inputmode="numeric" aria-label="SAC code"></td>
  <td><input data-k="quantity" type="number" min="0.01" step="0.01" value="${esc(l.quantity ?? 1)}" aria-label="Quantity"></td>
  <td><input data-k="unitPrice" type="number" min="0" step="0.01" value="${esc(l.unitPrice ?? '')}" aria-label="Unit price" placeholder="0.00"></td>
  <td><input data-k="discountPct" type="number" min="0" max="100" step="0.01" value="${esc(l.discountPct ?? 0)}" aria-label="Discount %"></td>
  <td class="num" data-amount>–</td>
  <td><button type="button" class="btn sm quiet" data-drop aria-label="Remove item">✕</button></td></tr>`;

async function invoiceForm(box, id, q) {
  const profile = await get('/api/accounts/profile');
  const existing = id ? await get(`/api/accounts/invoices/${encodeURIComponent(id)}`) : null;
  if (!profile.canManage || (existing && !existing.canEdit)) {
    box.innerHTML = empty(existing ? 'Only a draft can be changed' : 'Your role can\'t create invoices', existing ? `<a class="btn" href="#accounts/invoice/${existing.id}">Open the invoice</a>` : '');
    return;
  }
  let client = null;
  const wantClient = existing ? existing.clientId : /^\d+$/.test(q.get('client') || '') ? q.get('client') : null;
  if (wantClient) client = await get(`/api/clients/${wantClient}`);
  const wantRequest = existing ? existing.requestId : /^\d+$/.test(q.get('request') || '') ? Number(q.get('request')) : null;

  box.innerHTML = pageHead(existing ? 'Edit draft invoice' : 'Create Invoice') + tabs('') +
    `<form class="form crm-form acc-form" novalidate>
      <div class="acc-numbering wide"><b>${esc(profile.invoicePrefix)}/…</b><span class="sub">The invoice number is given when you save. A draft has none.</span></div>
      ${field('clientId', 'Client Name', '<div data-client></div>', { wide: true, required: true })}
      ${field('requestId', 'Bill a completed request', select('requestId', options({}, '', 'No request: a manual invoice')), { wide: true })}
      ${field('invoiceDate', 'Invoice date', input('invoiceDate', existing ? existing.invoiceDate : today(), `type="date" max="${today()}"`), { required: true })}
      ${field('dueDate', 'Due date', input('dueDate', existing ? existing.dueDate : '', 'type="date"'), { hint: `Empty: ${profile.paymentDays} days after the invoice date` })}
      ${field('reference', 'Reference', input('reference', existing ? existing.reference || '' : '', 'maxlength="120" placeholder="PO number or letter reference"'), { wide: true })}
      <div class="f wide" data-field="lines"><label>Items <i>*</i></label>
        <div class="acc-lines"><table><thead><tr><th>Description</th><th>SAC</th><th>Qty</th><th>Unit price (₹)</th><th>Disc %</th><th class="num">Amount</th><th></th></tr></thead><tbody data-lines></tbody></table></div>
        <button type="button" class="btn sm" data-add>+ Add item</button><div class="err" role="alert"></div><div class="hint" data-unpriced></div></div>
      <div class="acc-bottom wide">
        <div>${field('notes', 'Notes', textarea('notes', existing ? existing.notes || '' : '', 'rows="3" maxlength="2000"'))}
          ${field('terms', 'Terms & conditions', textarea('terms', existing ? existing.terms || '' : profile.terms || '', 'rows="3" maxlength="2000"'))}</div>
        <div class="acc-totals" data-totals></div></div>
      <fieldset class="wide acc-pay"><legend><label class="check"><input type="checkbox" id="acc-pay"> Record payment now</label></legend>
        <div class="acc-pay-fields" hidden>
          ${field('amount', 'Amount received (₹)', input('amount', '', 'type="number" min="0" step="0.01"'))}
          ${field('tds', 'TDS deducted (₹)', input('tds', '0', 'type="number" min="0" step="0.01"'))}
          ${field('mode', 'Mode', select('mode', options(MODES, 'UPI')))}
          ${field('payReference', 'UTR / cheque no.', input('payReference', '', 'maxlength="120"'))}
          <div class="f"><label>&nbsp;</label><button type="button" class="btn" data-full>Mark as fully paid</button></div>
          <div class="f wide" data-field="payment"><div class="err" role="alert"></div></div>
        </div></fieldset>
      <div class="form-actions wide"><a class="btn" href="${existing ? `#accounts/invoice/${existing.id}` : '#accounts'}">Cancel</a>
        <button type="button" class="btn" data-save="draft">Save as Draft</button>
        <button type="submit" class="btn" data-save="issue">Save</button>
        <button type="button" class="btn pri" data-save="print">Save &amp; Print</button></div>
    </form>`;

  const form = $('form', box);
  const rows = $('[data-lines]', form);
  const requestSelect = form.elements.requestId;
  const payBox = $('#acc-pay', form);
  let intra = true;
  let totals = invoiceTotals([], 0, true);

  const lines = () => $$('[data-line]', rows).map((tr) => {
    const v = (k) => { const el = $(`[data-k="${k}"]`, tr); return el ? el.value.trim() : ''; };
    return { description: v('description'), sacCode: v('sacCode') || null, equipmentId: num(v('equipmentId')), quantity: num(v('quantity')), unitPrice: num(v('unitPrice')), discountPct: num(v('discountPct')) || 0 };
  });
  const recompute = () => {
    const all = lines();
    $$('[data-line]', rows).forEach((tr, n) => { $('[data-amount]', tr).textContent = rupees(invoiceTotals([all[n]], 0, true).taxable); });
    totals = invoiceTotals(all, profile.gstRate, intra);
    const half = Number(profile.gstRate) / 2;
    $('[data-totals]', form).innerHTML = `<dl>
      <div><dt>Taxable amount</dt><dd>${rupees(totals.taxable)}</dd></div>
      ${intra ? `<div><dt>CGST @ ${half}%</dt><dd>${rupees(totals.cgst)}</dd></div><div><dt>SGST @ ${half}%</dt><dd>${rupees(totals.sgst)}</dd></div>`
        : `<div><dt>IGST @ ${esc(profile.gstRate)}%</dt><dd>${rupees(totals.igst)}</dd></div>`}
      <div><dt>Round off</dt><dd>${rupees(totals.roundOff)}</dd></div>
      <div class="acc-total"><dt>Total</dt><dd>${rupees(totals.total)}</dd></div></dl>
      <p class="sub">${esc(amountInWords(totals.total))}</p>
      <p class="sub">${client ? (intra ? 'Same state as BECQ: CGST + SGST' : `Other state (${esc(client.state)}): IGST`) : 'Choose the client to see the GST type'}</p>`;
  };
  const addLine = (l) => { rows.insertAdjacentHTML('beforeend', lineRow({ sacCode: profile.sacCode, ...l })); recompute(); };
  const setLines = (list) => { rows.innerHTML = ''; (list.length ? list : [{}]).forEach((l) => addLine(l)); };

  const loadRequests = async (selected) => {
    if (!client) { requestSelect.innerHTML = options({}, '', 'No request: a manual invoice'); return; }
    const billable = await get('/api/accounts/billable' + query({ clientId: client.id }));
    // A draft's own request is billable to itself.
    if (existing && existing.requestId && !billable.some((r) => r.id === existing.requestId)) billable.unshift({ id: existing.requestId, requestNo: existing.requestNo, reports: '' });
    requestSelect.innerHTML = options(Object.fromEntries(billable.map((r) => [' ' + r.id, `${r.requestNo}${r.reports !== '' ? ` · ${r.reports} report${r.reports === 1 ? '' : 's'}` : ''}`])), selected ? ' ' + selected : '', billable.length ? 'No request: a manual invoice' : 'No completed request to bill');
  };
  const pickClient = async (c) => {
    client = c ? await get(`/api/clients/${c.id}`) : null;
    intra = !client || client.stateCode === profile.companyStateCode;
    await loadRequests(null);
    recompute();
  };
  requestSelect.addEventListener('change', async () => {
    const requestId = requestSelect.value.trim();
    if (!requestId) return;
    const r = await get(`/api/accounts/from-request/${requestId}`);
    setLines(r.lines);
    $('[data-unpriced]', form).textContent = r.lines.length ? 'Enter the price for each item.' : '';
    toast(`Items filled from ${r.requestNo}`);
  });

  clientPicker($('[data-client]', form), { preset: client, locked: !!existing, onPick: pickClient });
  if (client) intra = client.stateCode === profile.companyStateCode;
  await loadRequests(wantRequest);
  if (existing) setLines(existing.lines);
  else if (wantRequest && client) { requestSelect.dispatchEvent(new Event('change')); setLines([]); }
  else setLines([]);

  rows.addEventListener('input', recompute);
  onClick(form, '[data-add]', () => addLine({}));
  rows.addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]');
    if (!drop) return;
    drop.closest('tr').remove();
    if (!$('[data-line]', rows)) addLine({});
    recompute();
  });
  payBox.addEventListener('change', () => { $('.acc-pay-fields', form).hidden = !payBox.checked; });
  onClick(form, '[data-full]', () => {
    const tds = Number(form.elements.tds.value) || 0;
    form.elements.amount.value = Math.max(0, totals.total - tds).toFixed(2);
  });

  const save = (how) => {
    const v = Object.fromEntries(['invoiceDate', 'dueDate', 'reference', 'notes', 'terms'].map((k) => [k, form.elements[k].value.trim() || null]));
    const payment = how !== 'draft' && payBox.checked ? { amount: num(form.elements.amount.value), tds: num(form.elements.tds.value) || 0, mode: form.elements.mode.value, reference: form.elements.payReference.value.trim() || null } : null;
    const body = { ...v, clientId: client ? client.id : null, requestId: num(requestSelect.value.trim()), lines: lines(), issue: how !== 'draft', version: existing ? existing.version : null, payment };
    busy($(`[data-save="${how}"]`, form), async () => {
      const r = existing ? await put(`/api/accounts/invoices/${existing.id}`, body) : await post('/api/accounts/invoices', body);
      toast(r.invoiceNo ? `Invoice ${r.invoiceNo} saved` : 'Draft saved');
      go(`accounts/invoice/${r.id}${how === 'print' ? '?print=1' : ''}`);
    }, form);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); save('issue'); });
  onClick(form, '[data-save="draft"]', () => save('draft'));
  onClick(form, '[data-save="print"]', () => save('print'));
}

/* ---------- One invoice ---------- */

/** The A4 tax invoice, the same on screen and on paper. */
function invoiceDocument(inv) {
  const c = inv.company;
  const half = Number(inv.gstRate) / 2;
  const line = (k, v) => v ? `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>` : '';
  const stamp = inv.status === 'DRAFT' ? '<div class="inv-stamp">DRAFT</div>' : inv.status === 'CANCELLED' ? '<div class="inv-stamp">CANCELLED</div>' : '';
  return `<article class="inv-doc">${stamp}
    <header class="inv-head"><div><h1>${esc(c.companyName || 'Company name not set')}</h1>
      <p>${esc(c.address || '')}</p><p>${esc([c.phone, c.email].filter(Boolean).join(' · '))}</p>
      <p>${c.gstin ? `GSTIN: <b>${esc(c.gstin)}</b>` : ''}${c.pan ? ` · PAN: <b>${esc(c.pan)}</b>` : ''}</p></div>
      <div class="inv-title"><h2>TAX INVOICE</h2>${line('Invoice No', inv.invoiceNo || 'Draft')}${line('Invoice date', fmtDate(inv.invoiceDate))}
        ${line('Due date', fmtDate(inv.dueDate))}${line('Request ID', inv.requestNo)}${line('Reference', inv.reference)}</div></header>
    <section class="inv-parties"><div><h3>Bill to</h3><b>${esc(inv.billName)}</b><p>${esc(inv.billAddress || '')}</p>
      ${inv.billGstin ? `<p>GSTIN: <b>${esc(inv.billGstin)}</b></p>` : ''}</div>
      <div><h3>Place of supply</h3><b>${esc(inv.billState)} (${esc(inv.billStateCode)})</b><p>${inv.intraState ? 'Intra-state: CGST + SGST' : 'Inter-state: IGST'}</p></div></section>
    <table class="inv-lines"><thead><tr><th>#</th><th>Description</th><th>SAC</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Disc %</th><th class="num">Amount</th></tr></thead>
      <tbody>${inv.lines.map((l, n) => `<tr><td>${n + 1}</td><td>${esc(l.description)}</td><td>${esc(l.sacCode)}</td><td class="num">${esc(l.quantity)}</td>
        <td class="num">${rupees(l.unitPrice)}</td><td class="num">${Number(l.discountPct) ? esc(l.discountPct) : '–'}</td><td class="num">${rupees(l.amount)}</td></tr>`).join('')}</tbody></table>
    <section class="inv-sum"><div class="inv-words"><h3>Amount in words</h3><p>${esc(amountInWords(inv.total))}</p>
      ${c.bankAccount ? `<h3>Bank details</h3><p>${esc(c.bankName)}<br>A/c No: <b>${esc(c.bankAccount)}</b> · IFSC: <b>${esc(c.bankIfsc)}</b>${c.bankBranch ? `<br>Branch: ${esc(c.bankBranch)}` : ''}${c.upiId ? `<br>UPI: ${esc(c.upiId)}` : ''}</p>` : ''}</div>
      <dl class="inv-totals"><div><dt>Taxable amount</dt><dd>${rupees(inv.taxable)}</dd></div>
        ${inv.intraState ? `<div><dt>CGST @ ${half}%</dt><dd>${rupees(inv.cgst)}</dd></div><div><dt>SGST @ ${half}%</dt><dd>${rupees(inv.sgst)}</dd></div>`
          : `<div><dt>IGST @ ${esc(inv.gstRate)}%</dt><dd>${rupees(inv.igst)}</dd></div>`}
        <div><dt>Round off</dt><dd>${rupees(inv.roundOff)}</dd></div><div class="inv-grand"><dt>Total</dt><dd>${rupees(inv.total)}</dd></div></dl></section>
    ${inv.notes ? `<section class="inv-notes"><h3>Notes</h3><p>${esc(inv.notes)}</p></section>` : ''}
    ${inv.terms ? `<section class="inv-notes"><h3>Terms & conditions</h3><p>${esc(inv.terms)}</p></section>` : ''}
    <footer class="inv-sign"><div>Receiver's signature</div><div>For ${esc(c.companyName || 'BECQ')}<br><br><br>Authorised signatory</div></footer>
  </article>`;
}

async function invoicePage(box, id, q) {
  const inv = await get(`/api/accounts/invoices/${encodeURIComponent(id)}`);
  const actions = ['<button class="btn" data-print>Print</button>',
    inv.canReceive ? '<button class="btn pri" data-receive>Record payment</button>' : '',
    inv.canEdit ? `<a class="btn pri" href="#accounts/invoice/${inv.id}/edit">Edit draft</a><button class="btn" data-delete>Delete draft</button>` : '',
    inv.canCancel ? '<button class="btn" data-cancel>Cancel invoice</button>' : ''].join('');
  const missing = !inv.company.companyName || !inv.company.gstin;
  box.innerHTML = pageHead(`${esc(inv.invoiceNo || 'Draft invoice')} ${paymentBadge(inv.paymentStatus)}`, actions) + tabs('') +
    (missing ? '<div class="note amber">BECQ\'s name or GSTIN is not set, so the printed invoice is incomplete. <a href="#accounts/company">Fill Company Details</a></div>' : '') +
    (inv.cancelReason ? `<div class="note">Cancelled: ${esc(inv.cancelReason)}</div>` : '') +
    `<div class="strip cards acc-money"><div class="stat"><b>${rupees(inv.total)}</b><span>Invoice total</span></div>
      <div class="stat"><b>${rupees(inv.settled)}</b><span>Received (with TDS)</span></div>
      <div class="stat ${Number(inv.balance) > 0 && inv.paymentStatus === 'OVERDUE' ? 'red' : ''}"><b>${rupees(inv.status === 'ISSUED' ? inv.balance : 0)}</b><span>Balance${inv.status === 'ISSUED' ? ` · due ${fmtDate(inv.dueDate)}` : ''}</span></div></div>
    ${invoiceDocument(inv)}
    <h3>Receipts</h3>${inv.receipts.length ? table(['Date', 'Amount', 'TDS', 'Mode', 'Reference', 'By'], inv.receipts.map((r) => `<tr><td>${fmtDate(r.receiptDate)}</td>
      <td class="num">${rupees(r.amount)}</td><td class="num">${rupees(r.tds)}</td><td>${esc(MODES[r.mode] || r.mode)}</td><td>${esc(r.reference || '–')}${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td><td>${esc(r.by || '–')}</td></tr>`))
      : '<p class="sub">No money received yet</p>'}`;
  const reload = () => load(box, () => invoicePage(box, id, new URLSearchParams()));
  const print = () => printHtml(invoiceDocument(inv));
  onClick(box, '[data-print]', print);
  onClick(box, '[data-receive]', () => modal({
    title: `Record payment for ${inv.invoiceNo}`, submit: 'Save payment',
    body: `<p class="sub">Balance ${rupees(inv.balance)}. Amount + TDS can't be more than that.</p>
      ${field('receiptDate', 'Date received', input('receiptDate', today(), `type="date" max="${today()}" min="${inv.invoiceDate}"`), { required: true })}
      ${field('amount', 'Amount received (₹)', input('amount', Number(inv.balance).toFixed(2), 'type="number" min="0" step="0.01"'), { required: true })}
      ${field('tds', 'TDS deducted (₹)', input('tds', '0', 'type="number" min="0" step="0.01"'))}
      ${field('mode', 'Mode', select('mode', options(MODES, 'UPI')))}
      ${field('reference', 'UTR / cheque no.', input('reference', '', 'maxlength="120"'), { hint: 'Needed unless it is cash' })}
      ${field('notes', 'Notes', input('notes', '', 'maxlength="500"'))}`,
    onSubmit: async (v) => {
      await post(`/api/accounts/invoices/${inv.id}/receipts`, { ...v, amount: num(v.amount), tds: num(v.tds) || 0 });
      toast('Payment recorded');
      reload();
    }
  }));
  onClick(box, '[data-cancel]', () => modal({
    title: `Cancel ${inv.invoiceNo}`, submit: 'Cancel invoice', danger: true,
    body: '<p class="sub">The number stays used and the invoice stays in the books as cancelled. This can\'t be undone.</p>' + reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(`/api/accounts/invoices/${inv.id}/cancel`, { version: inv.version, reason });
      toast(`${inv.invoiceNo} cancelled`);
      reload();
    }
  }));
  onClick(box, '[data-delete]', () => modal({
    title: 'Delete this draft?', submit: 'Delete draft', danger: true, body: '<p class="sub">A draft has no number, so nothing is lost from the books.</p>',
    onSubmit: async () => {
      await remove(`/api/accounts/invoices/${inv.id}?version=${inv.version}`);
      toast('Draft deleted');
      go('accounts');
    }
  }));
  if (q.get('print') === '1') print();
}

/* ---------- Outstanding ---------- */

async function outstandingPage(box) {
  const r = await get('/api/accounts/outstanding');
  const t = r.totals;
  const stat = (value, label, tone = '') => `<div class="stat ${tone}"><b>${rupees(value)}</b><span>${label}</span></div>`;
  box.innerHTML = pageHead('Outstanding') + tabs('outstanding') +
    `<div class="strip cards acc-money">${stat(t.balance, 'Total outstanding')}${stat(t.overdue, 'Overdue', Number(t.overdue) ? 'red' : '')}
      ${stat(t.days0to30, '0-30 days')}${stat(t.days31to60, '31-60 days')}${stat(t.days61to90, '61-90 days', Number(t.days61to90) ? 'amber' : '')}${stat(t.over90, 'Over 90 days', Number(t.over90) ? 'red' : '')}</div>` +
    (r.clients.length ? '<div class="acc-out">' + table(['Client Name', 'Invoices', '0-30', '31-60', '61-90', 'Over 90', 'Overdue', 'Balance'], r.clients.map((c) => `<tr>
      <td><a href="#accounts?client=${c.clientId}&status=ISSUED"><b>${esc(c.clientName)}</b></a><small>${esc(c.clientCity)}</small></td><td>${esc(c.invoices)}</td>
      <td class="num">${rupees(c.days0to30)}</td><td class="num">${rupees(c.days31to60)}</td><td class="num">${rupees(c.days61to90)}</td><td class="num">${rupees(c.over90)}</td>
      <td class="num">${Number(c.overdue) ? `<b class="acc-red">${rupees(c.overdue)}</b>` : rupees(0)}</td><td class="num"><b>${rupees(c.balance)}</b></td></tr>`)) + '</div>'
      : empty('Nothing is outstanding'));
}

/* ---------- GST summary ---------- */

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function gstPage(box, q) {
  const fy = /^\d{2}-\d{2}$/.test(q.get('fy') || '') ? q.get('fy') : '';
  const r = await get('/api/accounts/gst-summary' + query({ fy }));
  const start = Number(r.current.slice(0, 2));
  const years = [0, 1, 2].map((n) => `${String((start - n + 100) % 100).padStart(2, '0')}-${String((start - n + 101) % 100).padStart(2, '0')}`);
  const t = r.totals;
  box.innerHTML = pageHead('GST Summary', `<span class="toggle">${years.map((y) => `<a class="${y === r.financialYear ? 'on' : ''}" href="#accounts/gst?fy=${y}">FY 20${y}</a>`).join('')}</span>`) + tabs('gst') +
    (r.months.length ? '<div class="acc-gst">' + table(['Month', 'Invoices', 'Taxable', 'CGST', 'SGST', 'IGST', 'Round off', 'Total'], [...r.months.map((m) => `<tr>
      <td>${MONTH[Number(m.month.slice(5)) - 1]} ${m.month.slice(0, 4)}</td><td>${esc(m.invoices)}</td><td class="num">${rupees(m.taxable)}</td><td class="num">${rupees(m.cgst)}</td>
      <td class="num">${rupees(m.sgst)}</td><td class="num">${rupees(m.igst)}</td><td class="num">${rupees(m.roundOff)}</td><td class="num">${rupees(m.total)}</td></tr>`),
    `<tr class="acc-sum"><td><b>Total</b></td><td><b>${esc(t.invoices)}</b></td><td class="num"><b>${rupees(t.taxable)}</b></td><td class="num"><b>${rupees(t.cgst)}</b></td>
      <td class="num"><b>${rupees(t.sgst)}</b></td><td class="num"><b>${rupees(t.igst)}</b></td><td class="num"><b>${rupees(t.roundOff)}</b></td><td class="num"><b>${rupees(t.total)}</b></td></tr>`]) + '</div>'
      : empty(`No issued invoices in FY 20${r.financialYear}`));
}

/* ---------- BECQ's details ---------- */

async function companyPage(box) {
  const p = await get('/api/accounts/profile');
  const f = (name, label, attrs = '', opts = {}) => field(name, label, input(name, p[name] ?? '', `${attrs}${p.canManage ? '' : ' disabled'}`), opts);
  box.innerHTML = pageHead('Company Details') + tabs('company') +
    '<div class="note blue">Printed on every invoice. These move to Settings once that module is ready.</div>' +
    `<form class="form crm-form" novalidate>
      <fieldset class="wide"><legend>Company</legend>
        ${f('companyName', 'Company name', 'maxlength="160"', { wide: true })}
        ${field('address', 'Address', textarea('address', p.address || '', `rows="2" maxlength="400"${p.canManage ? '' : ' disabled'}`), { wide: true })}
        ${f('phone', 'Phone', 'maxlength="40"')}${f('email', 'Email', 'type="email" maxlength="120"')}
        ${f('gstin', 'GSTIN', 'maxlength="15" placeholder="33AABCB1234F1Z5"', { hint: `Must start with ${p.companyStateCode}, BECQ's state` })}${f('pan', 'PAN', 'maxlength="10"')}</fieldset>
      <fieldset class="wide"><legend>Bank details</legend>
        ${f('bankName', 'Bank name', 'maxlength="120"')}${f('bankAccount', 'Account number', 'maxlength="40"')}
        ${f('bankIfsc', 'IFSC', 'maxlength="11"')}${f('bankBranch', 'Branch', 'maxlength="120"')}${f('upiId', 'UPI ID', 'maxlength="80"')}</fieldset>
      <fieldset class="wide"><legend>Invoice defaults</legend>
        ${f('sacCode', 'SAC code', 'maxlength="8" inputmode="numeric"', { required: true })}${f('gstRate', 'GST rate (%)', 'type="number" min="0" max="28" step="0.01"', { required: true })}
        ${f('invoicePrefix', 'Invoice prefix', 'maxlength="10"', { required: true, hint: 'Numbers look like PREFIX/26-27/0001' })}${f('paymentDays', 'Payment due in (days)', 'type="number" min="0" max="365"')}
        ${field('terms', 'Default terms & conditions', textarea('terms', p.terms || '', `rows="3" maxlength="2000"${p.canManage ? '' : ' disabled'}`), { wide: true })}</fieldset>
      ${p.canManage ? '<div class="form-actions wide"><button class="btn pri">Save details</button></div>' : ''}</form>`;
  const form = $('form', box);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Object.fromEntries([...form.elements].filter((el) => el.name).map((el) => [el.name, el.value.trim() || null]));
    busy($('.btn.pri', form), async () => {
      await put('/api/accounts/profile', { ...v, gstRate: num(v.gstRate), paymentDays: num(v.paymentDays) });
      toast('Company details saved');
      load(box, () => companyPage(box));
    }, form);
  });
}
