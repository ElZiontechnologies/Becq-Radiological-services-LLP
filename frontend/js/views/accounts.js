/*
 * Accounts (PRD 12): GST invoices and quotations on a Swipe-style form, receipts with TDS, credit and debit notes,
 * expenses, outstanding with ageing, the monthly GST summary, the auditor's Excel workbook and BECQ's invoice details. The server works out every figure; the form only previews them.
 */
import {
  $, $$, ApiError, api, badge, busy, empty, esc, field, fmtDate, get, input, modal, onClick,
  options, pageHead, post, printHtml, put, query, reasonField, requireReason, select, table, textarea, toast, today, debounce
} from '../core.js';
import { amountInWords, amountInWordsInr, invoiceTotals, rupees } from '../money.js';
import { clientPicker, go, load } from './shared.js';

export function accountsPage(box, { params, query: q }) {
  const [page, id, sub] = params;
  if (page === 'new') return load(box, () => docForm(box, 'invoice', null, q));
  if (page === 'invoice' && id && sub === 'edit') return load(box, () => docForm(box, 'invoice', id, q));
  if (page === 'invoice' && id) return load(box, () => invoicePage(box, id, q));
  if (page === 'quotations') return load(box, () => quotationsPage(box));
  if (page === 'quotation-new') return load(box, () => docForm(box, 'quotation', null, q));
  if (page === 'quotation' && id && sub === 'edit') return load(box, () => docForm(box, 'quotation', id, q));
  if (page === 'quotation' && id) return load(box, () => quotationPage(box, id, q));
  if (page === 'notes') return load(box, () => notesPage(box));
  if (page === 'note' && id) return load(box, () => notePage(box, id));
  if (page === 'expenses') return load(box, () => expensesPage(box, q));
  if (page === 'receipts') return load(box, () => receiptsPage(box));
  if (page === 'outstanding') return load(box, () => outstandingPage(box));
  if (page === 'gst') return load(box, () => gstPage(box, q));
  return load(box, () => listPage(box));
}


const PAYMENT = {
  DRAFT: ['Draft', 'grey'], UNPAID: ['Unpaid', 'blue'], PART_PAID: ['Part paid', 'amber'], PAID: ['Paid', 'green'],
  OVERDUE: ['Overdue', 'red'], CANCELLED: ['Cancelled', 'grey']
};
const paymentBadge = (status) => badge(...(PAYMENT[status] || [status, 'grey']));
const MODES = { UPI: 'UPI', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', CASH: 'Cash' };
const num = (value) => value === null || value === undefined || value === '' ? null : Number(value);

/** DELETE through the same error handling as the other calls. */
async function remove(path) {
  const r = await api(path, { method: 'DELETE' });
  if (!r.ok) throw new ApiError(r.status, r.data);
  return r.data;
}

/* ---------- The Accounts page: one header, tabs with counts, a searchable list per tab ---------- */

const SUBTITLE = 'Quotations, GST invoices, receipts and outstanding.';
const TABS = [['', 'Invoices', 'invoices'], ['quotations', 'Quotations', 'quotations'], ['receipts', 'Receipts'],
  ['outstanding', 'Outstanding', 'outstanding'], ['notes', 'Credit / debit notes'], ['expenses', 'Expenses'], ['gst', 'GST summary']];

/** The tabs; counts appear beside Invoices, Quotations and Outstanding when known. */
const tabs = (current, counts = null) => `<div class="tabs acc-tabs">${TABS.map(([key, label, count]) =>
  `<a class="${key === current ? 'on' : ''}" href="#accounts${key ? '/' + key : ''}">${label}${count && counts ? ` <span class="acc-count">${esc(counts[count])}</span>` : ''}</a>`).join('')}</div>`;

/** "Accounts", its line and the tabs with their counts, as on every list tab. */
async function accountsHead(current) {
  const counts = await get('/api/accounts/counts');
  return pageHead('Accounts', '', SUBTITLE) + tabs(current, counts);
}

/** An empty tab: a ₹ mark, what goes here, and the button to start. */
const emptyState = (title, text, action = '') => `<div class="acc-empty"><div class="acc-empty-mark">₹</div><b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;

/**
 * A searchable list: the search box, "x of y", the add button on the right once there are rows (an empty list shows it
 * in its empty state instead), and the table or the empty state.
 * Searching filters the rows already loaded, by the text each row offers.
 */
function listView(box, { rows, placeholder, columns, row, text, emptyTitle, emptyText, action = '', className = '' }) {
  box.insertAdjacentHTML('beforeend', `<div class="filters acc-filters"><input type="search" data-search placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
    <span class="sub" data-count></span>${action && rows.length ? `<span class="acc-action">${action}</span>` : ''}</div><div class="acc-list ${className}" data-list></div>`);
  const list = $('[data-list]', box);
  const search = $('[data-search]', box);
  const draw = () => {
    const words = search.value.trim().toLowerCase();
    const shown = words ? rows.filter((r) => text(r).toLowerCase().includes(words)) : rows;
    $('[data-count]', box).textContent = `${shown.length} of ${rows.length}`;
    list.innerHTML = !rows.length ? emptyState(emptyTitle, emptyText, action)
      : shown.length ? table(columns, shown.map(row)) : empty('Nothing matches the search');
  };
  search.addEventListener('input', debounce(draw, 150));
  draw();
  return { list, draw };
}

/* ---------- Invoices ---------- */

const addInvoice = '<a class="btn pri" href="#accounts/new" data-new>+ Add invoice</a>';

async function listPage(box) {
  const [head, r] = await Promise.all([accountsHead(''), get('/api/accounts/invoices')]);
  box.innerHTML = head;
  listView(box, {
    rows: r.items, placeholder: 'Search invoices…', className: 'acc-invoices',
    columns: ['Invoice No', 'Date', 'Client Name', 'Request ID', 'Total', 'Balance', 'Status'],
    text: (i) => [i.invoiceNo, i.clientName, i.clientCity, i.requestNo].join(' '),
    row: (i) => `<tr><td><a href="#accounts/invoice/${i.id}"><b>${esc(i.invoiceNo || 'Draft')}</b></a></td><td>${fmtDate(i.invoiceDate)}</td>
      <td><a href="#accounts/invoice/${i.id}">${esc(i.clientName)}</a><small>${esc(i.clientCity)}</small></td><td>${esc(i.requestNo || '–')}</td>
      <td class="num">${rupees(i.total)}</td><td class="num">${i.status === 'ISSUED' ? rupees(i.balance) : '–'}</td><td>${paymentBadge(i.paymentStatus)}</td></tr>`,
    emptyTitle: 'No invoices yet', emptyText: 'Raise GST invoices against service requests. CGST + SGST or IGST is chosen automatically from the place of supply.',
    action: r.canManage ? addInvoice : ''
  });
}

/* ---------- Receipts ---------- */

async function receiptsPage(box) {
  const [head, rows] = await Promise.all([accountsHead('receipts'), get('/api/accounts/receipts')]);
  box.innerHTML = head;
  listView(box, {
    rows, placeholder: 'Search receipts…', className: 'acc-receipts',
    columns: ['Date', 'Invoice No', 'Client Name', 'Amount', 'TDS', 'Mode', 'Reference'],
    text: (r) => [r.invoiceNo, r.clientName, r.reference, MODES[r.mode]].join(' '),
    row: (r) => `<tr><td>${fmtDate(r.receiptDate)}</td><td><a href="#accounts/invoice/${r.invoiceId}"><b>${esc(r.invoiceNo)}</b></a></td>
      <td>${esc(r.clientName)}</td><td class="num">${rupees(r.amount)}</td><td class="num">${rupees(r.tds)}</td><td>${esc(MODES[r.mode] || r.mode)}</td>
      <td>${esc(r.reference || '–')}${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td></tr>`,
    emptyTitle: 'No receipts yet', emptyText: 'Money received is recorded against an invoice: open the invoice and choose Record payment.'
  });
}

/* ---------- Invoice and quotation form (Swipe-style) ---------- */

const lineRow = (l = {}) => `<tr data-line>
  <td><input data-k="description" value="${esc(l.description || '')}" maxlength="300" aria-label="Description" placeholder="Service or item">${l.equipmentId ? `<input type="hidden" data-k="equipmentId" value="${esc(l.equipmentId)}">` : ''}</td>
  <td><input data-k="sacCode" value="${esc(l.sacCode || '')}" maxlength="8" inputmode="numeric" aria-label="SAC code"></td>
  <td><input data-k="quantity" type="number" min="0.01" step="0.01" value="${esc(l.quantity ?? 1)}" aria-label="Quantity"></td>
  <td><input data-k="unitPrice" type="number" min="0" step="0.01" value="${esc(l.unitPrice ?? '')}" aria-label="Unit price" placeholder="0.00"></td>
  <td><input data-k="discountPct" type="number" min="0" max="100" step="0.01" value="${esc(l.discountPct ?? 0)}" aria-label="Discount %"></td>
  <td class="num" data-amount>–</td>
  <td><button type="button" class="btn sm quiet" data-drop aria-label="Remove item">✕</button></td></tr>`;

/**
 * The Swipe-style form for an invoice or a quotation: client, dates, items with live GST totals, notes and terms.
 * An invoice can also bill a completed request and record a payment; a quotation has a validity date instead.
 */
async function docForm(box, kind, id, q) {
  const quote = kind === 'quotation';
  const base = quote ? '/api/accounts/quotations' : '/api/accounts/invoices';
  const page = quote ? 'quotation' : 'invoice';
  const profile = await get('/api/accounts/profile');
  const existing = id ? await get(`${base}/${encodeURIComponent(id)}`) : null;
  if (!profile.canManage || (existing && !existing.canEdit)) {
    box.innerHTML = empty(existing ? (quote ? 'An accepted or rejected quotation can\'t be changed' : 'Only a draft can be changed') : `Your role can't create ${quote ? 'quotations' : 'invoices'}`,
      existing ? `<a class="btn" href="#accounts/${page}/${existing.id}">Open it</a>` : '');
    return;
  }
  let client = null;
  const wantClient = existing ? existing.clientId : /^\d+$/.test(q.get('client') || '') ? q.get('client') : null;
  if (wantClient) client = await get(`/api/clients/${wantClient}`);
  const wantRequest = !quote && (existing ? existing.requestId : /^\d+$/.test(q.get('request') || '') ? Number(q.get('request')) : null);
  const title = quote ? (existing ? `Edit ${existing.quoteNo}` : 'Create Quotation') : existing ? 'Edit draft invoice' : 'Create Invoice';
  const dateName = quote ? 'quoteDate' : 'invoiceDate';

  box.innerHTML = pageHead(title) + tabs(quote ? 'quotations' : '') +
    `<form class="form crm-form acc-form" novalidate>
      <div class="acc-numbering wide"><b>${quote ? (existing ? esc(existing.quoteNo) : 'QT/…') : `${esc(profile.invoicePrefix)}/…`}</b><span class="sub">${quote ? (existing ? 'Status: ' + esc(existing.status.toLowerCase()) : 'The quotation number is given when you save.') : 'The invoice number is given when you save. A draft has none.'}</span></div>
      ${field('clientId', 'Client Name', '<div data-client></div>', { wide: true, required: true })}
      ${quote ? '' : field('requestId', 'Bill a completed request', select('requestId', options({}, '', 'No request: a manual invoice')), { wide: true })}
      ${field('gstRate', 'GST %', input('gstRate', existing ? existing.gstRate : profile.gstRate, 'type="number" min="0" max="28" step="0.01"'), { required: true, hint: 'Same state: half CGST + half SGST. Other state: all IGST' })}
      ${field(dateName, quote ? 'Quotation date' : 'Invoice date', input(dateName, existing ? existing[dateName] : today(), `type="date" max="${today()}"`), { required: true })}
      ${quote ? field('validUntil', 'Valid until', input('validUntil', existing ? existing.validUntil : '', 'type="date"'), { hint: 'Empty: 30 days after the quotation date' })
        : field('dueDate', 'Due date', input('dueDate', existing ? existing.dueDate : '', 'type="date"'), { hint: `Empty: ${profile.paymentDays} days after the invoice date` })}
      ${field('reference', 'Reference', input('reference', existing ? existing.reference || '' : '', 'maxlength="120" placeholder="PO number or letter reference"'), { wide: true })}
      <div class="f wide" data-field="lines"><label>Items <i>*</i></label>
        <div class="acc-lines"><table><thead><tr><th>Description</th><th>SAC</th><th>Qty</th><th>Unit price (₹)</th><th>Disc %</th><th class="num">Amount</th><th></th></tr></thead><tbody data-lines></tbody></table></div>
        <button type="button" class="btn sm" data-add>+ Add item</button><div class="err" role="alert"></div><div class="hint" data-unpriced></div></div>
      <div class="acc-bottom wide">
        <div>${field('notes', 'Notes', textarea('notes', existing ? existing.notes || '' : '', 'rows="3" maxlength="2000"'))}
          ${field('terms', 'Terms & conditions', textarea('terms', existing ? existing.terms || '' : profile.terms || '', 'rows="3" maxlength="2000"'))}</div>
        <div class="acc-totals" data-totals></div></div>
      ${quote ? '' : `<fieldset class="wide acc-pay"><legend><label class="check"><input type="checkbox" id="acc-pay"> Record payment now</label></legend>
        <div class="acc-pay-fields" hidden>
          ${field('amount', 'Amount received (₹)', input('amount', '', 'type="number" min="0" step="0.01"'))}
          ${field('tds', 'TDS deducted (₹)', input('tds', '0', 'type="number" min="0" step="0.01"'))}
          ${field('mode', 'Mode', select('mode', options(MODES, 'UPI')))}
          ${field('payReference', 'UTR / cheque no.', input('payReference', '', 'maxlength="120"'))}
          <div class="f"><label>&nbsp;</label><button type="button" class="btn" data-full>Mark as fully paid</button></div>
          <div class="f wide" data-field="payment"><div class="err" role="alert"></div></div>
        </div></fieldset>`}
      <div class="form-actions wide"><a class="btn" href="${existing ? `#accounts/${page}/${existing.id}` : quote ? '#accounts/quotations' : '#accounts'}">Cancel</a>
        ${quote ? '' : '<button type="button" class="btn" data-save="draft">Save as Draft</button>'}
        <button type="submit" class="btn" data-save="issue">Save</button>
        <button type="button" class="btn pri" data-save="print">Save &amp; Print</button></div>
    </form>`;

  const form = $('form', box);
  const rows = $('[data-lines]', form);
  const requestSelect = form.elements.requestId || null;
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
    const rate = Number(form.elements.gstRate.value) || 0;
    totals = invoiceTotals(all, rate, intra);
    const half = rate / 2;
    $('[data-totals]', form).innerHTML = `<dl>
      <div><dt>Taxable amount</dt><dd>${rupees(totals.taxable)}</dd></div>
      <div><dt>CGST @ ${intra ? half : 0}%</dt><dd>${rupees(totals.cgst)}</dd></div>
      <div><dt>SGST @ ${intra ? half : 0}%</dt><dd>${rupees(totals.sgst)}</dd></div>
      <div><dt>IGST @ ${intra ? 0 : rate}%</dt><dd>${rupees(totals.igst)}</dd></div>
      <div><dt>Round off</dt><dd>${rupees(totals.roundOff)}</dd></div>
      <div class="acc-total"><dt>Total</dt><dd>${rupees(totals.total)}</dd></div></dl>
      <p class="sub">${esc(amountInWords(totals.total))}</p>
      <p class="sub">${client ? (intra ? 'Same state as BECQ: CGST + SGST' : `Other state (${esc(client.state)}): IGST`) : 'Choose the client to see the GST type'}</p>`;
  };
  const addLine = (l) => { rows.insertAdjacentHTML('beforeend', lineRow({ sacCode: profile.sacCode, ...l })); recompute(); };
  const setLines = (list) => { rows.innerHTML = ''; (list.length ? list : [{}]).forEach((l) => addLine(l)); };

  const loadRequests = async (selected) => {
    if (!requestSelect) return;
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
  if (requestSelect) {
    requestSelect.addEventListener('change', async () => {
      const requestId = requestSelect.value.trim();
      if (!requestId) return;
      const r = await get(`/api/accounts/from-request/${requestId}`);
      setLines(r.lines);
      $('[data-unpriced]', form).textContent = r.lines.length ? 'Enter the price for each item.' : '';
      toast(`Items filled from ${r.requestNo}`);
    });
  }

  clientPicker($('[data-client]', form), { preset: client, locked: !!existing && !quote, onPick: pickClient });
  if (client) intra = client.stateCode === profile.companyStateCode;
  await loadRequests(wantRequest);
  if (existing) setLines(existing.lines);
  else if (wantRequest && client) { requestSelect.dispatchEvent(new Event('change')); setLines([]); }
  else setLines([]);

  rows.addEventListener('input', recompute);
  form.elements.gstRate.addEventListener('input', recompute);
  onClick(form, '[data-add]', () => addLine({}));
  rows.addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]');
    if (!drop) return;
    drop.closest('tr').remove();
    if (!$('[data-line]', rows)) addLine({});
    recompute();
  });
  if (payBox) {
    payBox.addEventListener('change', () => { $('.acc-pay-fields', form).hidden = !payBox.checked; });
    onClick(form, '[data-full]', () => {
      const tds = Number(form.elements.tds.value) || 0;
      form.elements.amount.value = Math.max(0, totals.total - tds).toFixed(2);
    });
  }

  const save = (how) => {
    const keys = quote ? ['quoteDate', 'validUntil', 'reference', 'notes', 'terms'] : ['invoiceDate', 'dueDate', 'reference', 'notes', 'terms'];
    const v = Object.fromEntries(keys.map((k) => [k, form.elements[k].value.trim() || null]));
    const common = { ...v, clientId: client ? client.id : null, lines: lines(), version: existing ? existing.version : null, gstRate: num(form.elements.gstRate.value) };
    const payment = !quote && how !== 'draft' && payBox.checked ? { amount: num(form.elements.amount.value), tds: num(form.elements.tds.value) || 0, mode: form.elements.mode.value, reference: form.elements.payReference.value.trim() || null } : null;
    const body = quote ? common : { ...common, requestId: num(requestSelect.value.trim()), issue: how !== 'draft', payment };
    busy($(`[data-save="${how}"]`, form), async () => {
      const r = existing ? await put(`${base}/${existing.id}`, body) : await post(base, body);
      toast(quote ? `Quotation ${r.quoteNo} saved` : r.invoiceNo ? `Invoice ${r.invoiceNo} saved` : 'Draft saved');
      go(`accounts/${page}/${r.id}${how === 'print' ? '?print=1' : ''}`);
    }, form);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); save('issue'); });
  onClick(form, '[data-save="draft"]', () => save('draft'));
  onClick(form, '[data-save="print"]', () => save('print'));
}

/* ---------- One invoice ---------- */

/** The logo printed at the top left of every document. Replace this file to change it. */
const DOC_LOGO = '/images/logo.png';

/** "33-TAMIL NADU", as Swipe prints the place of supply. */
const placeOfSupply = (code, state) => `${code || ''}-${String(state || '').toUpperCase()}`;

/**
 * One A4 document laid out like BECQ's Swipe invoices: logo and title on the left, the company on the right, a blue
 * rule, "Bill To" beside the document's numbers, the items under a blue header, the totals, the amount in words, the
 * amount payable, and the signatory. Used for invoices, quotations and credit and debit notes.
 */
function swipeDocument({ title, keys, company: c, bill, lines, money, payable, stamp, notes, terms }) {
  const half = Number(money.gstRate) / 2;
  const pct = (n) => `${Number(n).toFixed(1)}%`;
  const qty = lines.reduce((sum, l) => sum + Number(l.quantity || 0), 0);
  // Printed line by line as typed in the company address.
  const companyLines = String(c.address || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const set = (v) => v ? `<b>${esc(v)}</b>` : '<i>Not set</i>';
  const bank = `<div class="sw-block"><h4>Bank Account Details</h4><p>Bank: ${set(c.bankName)}</p><p>Account #: ${set(c.bankAccount)}</p>
    <p>IFSC Code: ${set(c.bankIfsc)}</p>${c.bankBranch ? `<p>Branch: <b>${esc(c.bankBranch)}</b></p>` : ''}${c.upiId ? `<p>UPI: <b>${esc(c.upiId)}</b></p>` : ''}</div>`;
  const sacs = [...new Set(lines.map((l) => l.sacCode).filter(Boolean))].join(', ');
  return `<article class="inv-doc sw-doc">${stamp ? `<div class="inv-stamp">${esc(stamp)}</div>` : ''}
    <header class="sw-head">
      <div class="sw-brand"><div class="sw-logo"><img src="${DOC_LOGO}" alt=""></div><div class="sw-title">${esc(title)}</div></div>
      <div class="sw-company"><h1>${esc(c.companyName || 'Company name not set')}</h1>
        <p class="sw-gstin">GSTIN ${c.gstin ? `<b>${esc(c.gstin)}</b>` : '<i>not set</i>'}</p></div>
    </header>
    <section class="sw-parties">
      <div class="sw-bill"><h4>From:</h4><b>${esc(c.companyName || 'Company name not set')}</b>
        <p>GSTIN: ${c.gstin ? esc(c.gstin) : '<i>not set</i>'}</p>
        ${companyLines.map((x) => `<p>${esc(x)}</p>`).join('')}
        ${c.phone ? `<p>Ph: ${esc(c.phone)}</p>` : ''}${c.email ? `<p>${esc(c.email)}</p>` : ''}</div>
      <div class="sw-bill"><h4>Bill To:</h4><b>${esc(bill.name)}</b>
        <p>GSTIN: ${bill.gstin ? esc(bill.gstin) : 'Unregistered'}</p>${bill.phone ? `<p>Ph: ${esc(bill.phone)}</p>` : ''}${bill.email ? `<p>${esc(bill.email)}</p>` : ''}
        ${bill.address ? `<p>${esc(bill.address)}</p>` : ''}</div>
      <dl class="sw-keys">${[...keys, ['SAC', sacs], ['GST Rate', pct(money.gstRate)]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(k)}:</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    </section>
    <table class="sw-items"><thead><tr><th>#</th><th>Item</th><th class="sw-sac">HSN/SAC</th><th class="num">Amount</th></tr></thead>
      <tbody>${lines.map((l, n) => {
        const detail = Number(l.quantity) !== 1 || Number(l.discountPct) ? `<small>${esc(l.quantity)} × ${rupees(l.unitPrice)}${Number(l.discountPct) ? ` less ${esc(l.discountPct)}%` : ''}</small>` : '';
        return `<tr><td>${n + 1}</td><td><b>${esc(l.description)}</b>${detail}</td><td class="sw-sac">${esc(l.sacCode || '-')}</td><td class="num">${rupees(l.amount).slice(1)}</td></tr>`;
      }).join('')}</tbody></table>
    <section class="sw-totals">
      <dl><div><dt>Taxable Amount</dt><dd>${rupees(money.taxable)}</dd></div>
        <div><dt>CGST ${pct(money.intraState ? half : 0)}</dt><dd>${rupees(money.cgst)}</dd></div>
        <div><dt>SGST ${pct(money.intraState ? half : 0)}</dt><dd>${rupees(money.sgst)}</dd></div>
        <div><dt>IGST ${pct(money.intraState ? 0 : money.gstRate)}</dt><dd>${rupees(money.igst)}</dd></div>
        ${Number(money.roundOff) ? `<div><dt>Round Off</dt><dd>${rupees(money.roundOff)}</dd></div>` : ''}
        <div class="sw-total"><dt>Total</dt><dd>${rupees(money.total)}</dd></div></dl>
    </section>
    <div class="sw-words"><span>Total Items / Qty : ${lines.length} / ${Number(qty.toFixed(2))}</span><span>Total amount (in words): ${esc(amountInWordsInr(money.total))}</span></div>
    ${payable ? `<div class="sw-payable"><span>${esc(payable[0])}:</span><b>${rupees(payable[1]).replace("₹", "₹ ")}</b></div>` : ''}
    <section class="sw-foot">
      <div>${bank}${notes ? `<div class="sw-block"><h4>Notes</h4><p>${esc(notes)}</p></div>` : ''}${terms ? `<div class="sw-block"><h4>Terms and Conditions</h4><p>${esc(terms)}</p></div>` : ''}</div>
      <div class="sw-sign"><p>For ${esc(c.companyName || 'BECQ')}</p><p class="sw-signatory">Authorized Signatory</p></div>
    </section>
    <footer class="sw-page">Page 1 / 1 • This is a computer generated document and requires no signature.</footer>
  </article>`;
}

/** The A4 tax invoice or quotation, the same on screen and on paper. */
function documentHtml(inv, kind = 'invoice') {
  const quote = kind === 'quotation';
  return swipeDocument({
    title: quote ? 'QUOTATION' : 'TAX INVOICE',
    keys: quote
      ? [['Quotation #', inv.quoteNo], ['Quotation Date', fmtDate(inv.quoteDate)], ['Valid Until', fmtDate(inv.validUntil)], ['Reference', inv.reference], ['Place of Supply', placeOfSupply(inv.billStateCode, inv.billState)]]
      : [['Invoice #', inv.invoiceNo || 'Draft'], ['Invoice Date', fmtDate(inv.invoiceDate)], ['Due Date', fmtDate(inv.dueDate)], ['Request ID', inv.requestNo], ['Reference', inv.reference], ['Place of Supply', placeOfSupply(inv.billStateCode, inv.billState)]],
    company: inv.company,
    bill: { name: inv.billName, gstin: inv.billGstin, phone: inv.billPhone, email: inv.billEmail, address: inv.billAddress },
    lines: inv.lines,
    money: inv,
    payable: quote ? null : ['Amount Payable', inv.total],
    stamp: quote ? (inv.status === 'REJECTED' ? 'REJECTED' : '') : inv.status === 'DRAFT' ? 'DRAFT' : inv.status === 'CANCELLED' ? 'CANCELLED' : '',
    notes: inv.notes, terms: inv.terms
  });
}

async function invoicePage(box, id, q) {
  const inv = await get(`/api/accounts/invoices/${encodeURIComponent(id)}`);
  const actions = ['<button class="btn" data-print>Print</button>',
    inv.canReceive ? '<button class="btn pri" data-receive>Record payment</button>' : '',
    inv.canEdit ? `<a class="btn pri" href="#accounts/invoice/${inv.id}/edit">Edit draft</a><button class="btn" data-delete>Delete draft</button>` : '',
    inv.canCancel ? '<button class="btn" data-note="CREDIT">Credit note</button><button class="btn" data-note="DEBIT">Debit note</button><button class="btn" data-cancel>Cancel invoice</button>' : ''].join('');
  const adjusted = Number(inv.credits) || Number(inv.debits);
  const missing = !inv.company.companyName || !inv.company.gstin;
  box.innerHTML = pageHead(`${esc(inv.invoiceNo || 'Draft invoice')} ${paymentBadge(inv.paymentStatus)}`, actions) + tabs('') +
    (missing ? '<div class="note amber">BECQ\'s name or GSTIN is not set yet, so the printed invoice is incomplete. They come from Settings.</div>' : '') +
    (inv.cancelReason ? `<div class="note">Cancelled: ${esc(inv.cancelReason)}</div>` : '') +
    `<div class="strip cards acc-money"><div class="stat"><b>${rupees(inv.total)}</b><span>Invoice total</span></div>
      ${adjusted ? `<div class="stat"><b>${rupees(Number(inv.debits) - Number(inv.credits))}</b><span>Credit / debit notes</span></div>` : ''}
      <div class="stat"><b>${rupees(inv.settled)}</b><span>Received (with TDS)</span></div>
      <div class="stat ${Number(inv.balance) > 0 && inv.paymentStatus === 'OVERDUE' ? 'red' : ''}"><b>${rupees(inv.status === 'ISSUED' ? inv.balance : 0)}</b><span>Balance${inv.status === 'ISSUED' ? ` · due ${fmtDate(inv.dueDate)}` : ''}</span></div></div>
    ${documentHtml(inv)}
    <h3>Receipts</h3>${inv.receipts.length ? table(['Date', 'Amount', 'TDS', 'Mode', 'Reference', 'By'], inv.receipts.map((r) => `<tr><td>${fmtDate(r.receiptDate)}</td>
      <td class="num">${rupees(r.amount)}</td><td class="num">${rupees(r.tds)}</td><td>${esc(MODES[r.mode] || r.mode)}</td><td>${esc(r.reference || '–')}${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td><td>${esc(r.by || '–')}</td></tr>`))
      : '<p class="sub">No money received yet</p>'}
    ${inv.adjustments.length ? `<h3>Credit / debit notes</h3>${table(['Note No', 'Type', 'Date', 'Reason', 'Total', 'Status'], inv.adjustments.map((n) => `<tr>
      <td><a href="#accounts/note/${n.id}"><b>${esc(n.noteNo)}</b></a></td><td>${esc(KIND[n.kind])}</td><td>${fmtDate(n.noteDate)}</td><td>${esc(n.reason)}</td>
      <td class="num">${n.kind === 'CREDIT' ? '−' : ''}${rupees(n.total)}</td><td>${badge(...NOTE_STATUS[n.status])}</td></tr>`))}` : ''}`;
  const reload = () => load(box, () => invoicePage(box, id, new URLSearchParams()));
  const print = () => printHtml(documentHtml(inv));
  onClick(box, '[data-print]', print);
  onClick(box, '[data-note]', (b) => noteDialog(inv, b.dataset.note, reload));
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

/* ---------- Credit and debit notes ---------- */

const KIND = { CREDIT: 'Credit note', DEBIT: 'Debit note' };

/** Asks for the note's date, reason and taxable value, shows the tax as the invoice is taxed, and saves it. */
function noteDialog(inv, kind, done) {
  const half = Number(inv.gstRate) / 2;
  modal({
    title: `${KIND[kind]} for ${inv.invoiceNo}`, submit: `Save ${KIND[kind].toLowerCase()}`,
    body: `<p class="sub">${kind === 'CREDIT' ? 'Lowers what the client owes (a later discount, a wrong amount). It can\'t be more than the balance ' + rupees(inv.balance) + '.' : 'Raises what the client owes (extra work billed later).'}
      Taxed like the invoice: ${inv.intraState ? `CGST ${half}% + SGST ${half}%` : `IGST ${esc(inv.gstRate)}%`}.</p>
      ${field('noteDate', 'Date', input('noteDate', today(), `type="date" max="${today()}" min="${inv.invoiceDate}"`), { required: true })}
      ${field('taxable', 'Taxable value (₹, before GST)', input('taxable', '', 'type="number" min="0.01" step="0.01"'), { required: true })}
      <p class="sub" data-note-total></p>
      ${reasonField(500, 'Reason (at least 10 characters)')}`,
    onSubmit: async (v) => {
      requireReason(v.reason, 10);
      const r = await post(`/api/accounts/invoices/${inv.id}/notes`, { kind, noteDate: v.noteDate, reason: v.reason, taxable: num(v.taxable) });
      toast(`${r.noteNo} saved`);
      done();
    }
  });
  const taxable = $('#modal [name=taxable]');
  taxable.addEventListener('input', () => {
    const t = invoiceTotals([{ quantity: 1, unitPrice: Number(taxable.value) || 0 }], inv.gstRate, inv.intraState);
    $('#modal [data-note-total]').textContent = `With GST: ${rupees(t.total)}`;
  });
}

const NOTE_STATUS = { ISSUED: ['Issued', 'green'], CANCELLED: ['Cancelled', 'grey'] };

async function notesPage(box) {
  const [head, rows] = await Promise.all([accountsHead('notes'), get('/api/accounts/notes')]);
  box.innerHTML = head;
  listView(box, {
    rows, placeholder: 'Search notes…', className: 'acc-notes',
    columns: ['Note No', 'Type', 'Date', 'Invoice No', 'Client Name', 'Total', 'Status'],
    text: (n) => [n.noteNo, KIND[n.kind], n.invoiceNo, n.clientName, n.reason].join(' '),
    row: (n) => `<tr><td><a href="#accounts/note/${n.id}"><b>${esc(n.noteNo)}</b></a></td><td>${esc(KIND[n.kind])}</td><td>${fmtDate(n.noteDate)}</td>
      <td><a href="#accounts/invoice/${n.invoiceId}">${esc(n.invoiceNo)}</a></td><td><a href="#accounts/note/${n.id}">${esc(n.clientName)}</a><small>${esc(n.reason)}</small></td>
      <td class="num">${n.kind === 'CREDIT' ? '−' : ''}${rupees(n.total)}</td><td>${badge(...NOTE_STATUS[n.status])}</td></tr>`,
    emptyTitle: 'No credit or debit notes yet', emptyText: 'A credit note lowers what an invoice asks for; a debit note raises it. Open the invoice and choose Credit note or Debit note.'
  });
}

function noteDocument(n) {
  const credit = n.kind === 'CREDIT';
  return swipeDocument({
    title: credit ? 'CREDIT NOTE' : 'DEBIT NOTE',
    keys: [['Note #', n.noteNo], ['Note Date', fmtDate(n.noteDate)], ['Against Invoice #', n.invoiceNo], ['Invoice Date', fmtDate(n.invoiceDate)], ['Place of Supply', placeOfSupply(n.billStateCode, n.billState)]],
    company: n.company,
    bill: { name: n.billName, gstin: n.billGstin, phone: n.billPhone, email: n.billEmail, address: n.billAddress },
    lines: [{ description: n.reason, sacCode: n.company.sacCode, quantity: 1, unitPrice: n.taxable, discountPct: 0, amount: n.taxable }],
    money: n,
    payable: [credit ? 'Amount Credited' : 'Amount Payable', n.total],
    stamp: n.status === 'CANCELLED' ? 'CANCELLED' : ''
  });
}

async function notePage(box, id) {
  const n = await get(`/api/accounts/notes/${encodeURIComponent(id)}`);
  box.innerHTML = pageHead(`${esc(n.noteNo)} ${badge(...NOTE_STATUS[n.status])}`,
    `<a class="btn" href="#accounts/invoice/${n.invoiceId}">Open ${esc(n.invoiceNo)}</a><button class="btn" data-print>Print</button>${n.canCancel ? '<button class="btn" data-cancel>Cancel note</button>' : ''}`) + tabs('notes') +
    (n.cancelReason ? `<div class="note">Cancelled: ${esc(n.cancelReason)}</div>` : '') + noteDocument(n);
  onClick(box, '[data-print]', () => printHtml(noteDocument(n)));
  onClick(box, '[data-cancel]', () => modal({
    title: `Cancel ${n.noteNo}`, submit: 'Cancel note', danger: true,
    body: '<p class="sub">The number stays used. This can\'t be undone.</p>' + reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(`/api/accounts/notes/${n.id}/cancel`, { reason });
      toast(`${n.noteNo} cancelled`);
      load(box, () => notePage(box, id));
    }
  }));
}

/* ---------- Quotations ---------- */

const QUOTE = { DRAFT: ['Draft', 'grey'], SENT: ['Sent', 'blue'], ACCEPTED: ['Accepted', 'green'], REJECTED: ['Rejected', 'red'] };
const quoteBadge = (qt) => badge(...QUOTE[qt.status]) + (qt.expired ? ' ' + badge('Expired', 'amber') : '');

async function quotationsPage(box) {
  const [head, r] = await Promise.all([accountsHead('quotations'), get('/api/accounts/quotations')]);
  box.innerHTML = head;
  listView(box, {
    rows: r.items, placeholder: 'Search quotations…', className: 'acc-quotes',
    columns: ['Quotation No', 'Date', 'Valid until', 'Client Name', 'Total', 'Status', 'Invoice No'],
    text: (qt) => [qt.quoteNo, qt.clientName, qt.clientCity, QUOTE[qt.status][0], qt.invoiceNo].join(' '),
    row: (qt) => `<tr><td><a href="#accounts/quotation/${qt.id}"><b>${esc(qt.quoteNo)}</b></a></td><td>${fmtDate(qt.quoteDate)}</td><td>${fmtDate(qt.validUntil)}</td>
      <td><a href="#accounts/quotation/${qt.id}">${esc(qt.clientName)}</a><small>${esc(qt.clientCity)}</small></td><td class="num">${rupees(qt.total)}</td>
      <td>${quoteBadge(qt)}</td><td>${qt.invoiceId ? `<a href="#accounts/invoice/${qt.invoiceId}">${esc(qt.invoiceNo || 'Draft')}</a>` : '–'}</td></tr>`,
    emptyTitle: 'No quotations yet', emptyText: 'Send a client the price before the work. An accepted quotation becomes an invoice in one click.',
    action: r.canManage ? '<a class="btn pri" href="#accounts/quotation-new" data-new>+ Add quotation</a>' : ''
  });
}

const NEXT_LABEL = { SENT: 'Mark as sent', ACCEPTED: 'Mark accepted', REJECTED: 'Mark rejected' };

async function quotationPage(box, id, q) {
  const qt = await get(`/api/accounts/quotations/${encodeURIComponent(id)}`);
  const actions = ['<button class="btn" data-print>Print</button>',
    qt.canEdit ? `<a class="btn" href="#accounts/quotation/${qt.id}/edit">Edit</a>` : '',
    ...qt.next.map((s) => `<button class="btn" data-status="${s}">${NEXT_LABEL[s]}</button>`),
    qt.canConvert ? '<button class="btn pri" data-convert>Convert to invoice</button>' : '',
    qt.invoiceId ? `<a class="btn" href="#accounts/invoice/${qt.invoiceId}">Open invoice ${esc(qt.invoiceNo || '(draft)')}</a>` : ''].join('');
  box.innerHTML = pageHead(`${esc(qt.quoteNo)} ${quoteBadge(qt)}`, actions) + tabs('quotations') +
    (qt.expired ? `<div class="note amber">Valid until ${fmtDate(qt.validUntil)}; that date has passed. Edit the validity before sending it again.</div>` : '') +
    documentHtml(qt, 'quotation');
  const reload = () => load(box, () => quotationPage(box, id, new URLSearchParams()));
  const print = () => printHtml(documentHtml(qt, 'quotation'));
  onClick(box, '[data-print]', print);
  onClick(box, '[data-status]', (b) => busy(b, async () => {
    await post(`/api/accounts/quotations/${qt.id}/status`, { status: b.dataset.status, version: qt.version });
    toast(`${qt.quoteNo}: ${NEXT_LABEL[b.dataset.status].replace('Mark ', '').replace('as ', '')}`);
    reload();
  }));
  onClick(box, '[data-convert]', (b) => busy(b, async () => {
    const r = await post(`/api/accounts/quotations/${qt.id}/convert`, { version: qt.version });
    toast('Draft invoice made. Check it and save');
    go(`accounts/invoice/${r.invoiceId}/edit`);
  }));
  if (q.get('print') === '1') print();
}

/* ---------- Expenses ---------- */

const CATEGORIES = { TRAVEL: 'Travel', CALIBRATION: 'Calibration', CONSUMABLES: 'Consumables', OTHER: 'Other' };
const EXPENSE_MODES = { ...MODES, CARD: 'Card' };

async function expensesPage(box, q) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.get('month') || '') ? q.get('month') : today().slice(0, 7);
  const [head, r] = await Promise.all([accountsHead('expenses'), get('/api/accounts/expenses' + query({ month }))]);
  box.innerHTML = head +
    `<div class="filters acc-filters"><input type="month" data-month value="${esc(month)}" max="${today().slice(0, 7)}" aria-label="Month"></div>
    <div class="strip cards acc-money"><div class="stat"><b>${rupees(r.total)}</b><span>Total this month</span></div>
      ${Object.entries(CATEGORIES).map(([k, label]) => `<div class="stat"><b>${rupees(r.byCategory[k])}</b><span>${label}</span></div>`).join('')}</div>
    <div data-expenses></div>`;
  // A fresh element each time the page is drawn, so its click handler is never added twice.
  const wrap = $('[data-expenses]', box);
  $('[data-month]', box).addEventListener('change', (e) => { if (e.target.value) go('accounts/expenses' + query({ month: e.target.value })); });
  listView(wrap, {
    rows: r.items, placeholder: 'Search expenses…', className: 'acc-exp',
    columns: ['Date', 'Category', 'Description', 'Paid to', 'Mode', 'Request ID', 'Amount', ''],
    text: (e) => [CATEGORIES[e.category], e.description, e.paidTo, e.reference, e.requestNo].join(' '),
    row: (e) => `<tr><td>${fmtDate(e.expenseDate)}</td><td>${esc(CATEGORIES[e.category])}</td><td>${esc(e.description)}${e.reference ? `<small>${esc(e.reference)}</small>` : ''}</td>
      <td>${esc(e.paidTo || '–')}</td><td>${esc(EXPENSE_MODES[e.mode] || e.mode)}</td><td>${esc(e.requestNo || '–')}</td><td class="num">${rupees(e.amount)}</td>
      <td class="right">${r.canManage ? `<button class="btn sm" data-edit="${e.id}">Edit</button> <button class="btn sm quiet" data-del="${e.id}">Delete</button>` : ''}</td></tr>`,
    emptyTitle: 'No expenses this month', emptyText: 'Travel, calibration, consumables and other spending, linked to a service request where it was for one.',
    action: r.canManage ? '<button class="btn pri" data-add>+ Add expense</button>' : ''
  });

  const open = async (e) => {
    const recent = await get('/api/requests' + query({ page: 1 })).catch(() => ({ items: [] }));
    const requests = Object.fromEntries((recent.items || []).map((x) => [' ' + x.id, `${x.requestNo} · ${x.clientName}`]));
    if (e && e.requestId && !requests[' ' + e.requestId]) requests[' ' + e.requestId] = e.requestNo;
    modal({
      title: e ? 'Change expense' : 'Add expense', submit: 'Save expense',
      body: `${field('expenseDate', 'Date', input('expenseDate', e ? e.expenseDate : today(), `type="date" max="${today()}"`), { required: true })}
        ${field('category', 'Category', select('category', options(CATEGORIES, e ? e.category : 'TRAVEL')), { required: true })}
        ${field('description', 'Description', input('description', e ? e.description : '', 'maxlength="300" placeholder="Bus to Erode for KG Hospital QA"'), { required: true })}
        ${field('amount', 'Amount (₹)', input('amount', e ? e.amount : '', 'type="number" min="0.01" step="0.01"'), { required: true })}
        ${field('paidTo', 'Paid to', input('paidTo', e ? e.paidTo || '' : '', 'maxlength="160"'))}
        ${field('mode', 'Mode', select('mode', options(EXPENSE_MODES, e ? e.mode : 'CASH')))}
        ${field('reference', 'Bill / UTR no.', input('reference', e ? e.reference || '' : '', 'maxlength="120"'))}
        ${field('requestId', 'For service request', select('requestId', options(requests, e && e.requestId ? ' ' + e.requestId : '', 'Not for a request')))}`,
      onSubmit: async (v) => {
        const body = { ...v, amount: num(v.amount), requestId: num((v.requestId || '').trim()) };
        if (e) await put(`/api/accounts/expenses/${e.id}`, body); else await post('/api/accounts/expenses', body);
        toast('Expense saved');
        load(box, () => expensesPage(box, q));
      }
    });
  };
  // The list redraws as the search changes, so its buttons are reached through the wrapper.
  wrap.addEventListener('click', (ev) => {
    const add = ev.target.closest('[data-add]');
    const edit = ev.target.closest('[data-edit]');
    const del = ev.target.closest('[data-del]');
    if (add) open(null);
    if (edit) open(r.items.find((x) => x.id === Number(edit.dataset.edit)));
    if (!del) return;
    const e = r.items.find((x) => x.id === Number(del.dataset.del));
    modal({
      title: 'Delete this expense?', submit: 'Delete', danger: true, body: `<p class="sub">${esc(e.description)} · ${rupees(e.amount)}. The audit log keeps a record.</p>`,
      onSubmit: async () => {
        await remove(`/api/accounts/expenses/${e.id}`);
        toast('Expense deleted');
        load(box, () => expensesPage(box, q));
      }
    });
  });
}

/** The auditor's workbook for a financial year: Invoices, Receipts, Credit & Debit Notes, Expenses. */
const exportButton = (fy) => `<a class="btn" href="/api/accounts/export.xlsx${fy ? '?fy=' + encodeURIComponent(fy) : ''}" download>Export to Excel</a>`;

/* ---------- Outstanding ---------- */

async function outstandingPage(box) {
  const [head, r] = await Promise.all([accountsHead('outstanding'), get('/api/accounts/outstanding')]);
  const t = r.totals;
  const stat = (value, label, tone = '') => `<div class="stat ${tone}"><b>${rupees(value)}</b><span>${label}</span></div>`;
  box.innerHTML = head +
    `<div class="strip cards acc-money">${stat(t.balance, 'Total outstanding')}${stat(t.overdue, 'Overdue', Number(t.overdue) ? 'red' : '')}
      ${stat(t.days0to30, '0-30 days')}${stat(t.days31to60, '31-60 days')}${stat(t.days61to90, '61-90 days', Number(t.days61to90) ? 'amber' : '')}${stat(t.over90, 'Over 90 days', Number(t.over90) ? 'red' : '')}</div>`;
  listView(box, {
    rows: r.clients, placeholder: 'Search clients…', className: 'acc-out',
    columns: ['Client Name', 'Invoices', '0-30', '31-60', '61-90', 'Over 90', 'Overdue', 'Balance'],
    text: (c) => [c.clientName, c.clientCity].join(' '),
    row: (c) => `<tr><td><b>${esc(c.clientName)}</b><small>${esc(c.clientCity)}</small></td><td>${esc(c.invoices)}</td>
      <td class="num">${rupees(c.days0to30)}</td><td class="num">${rupees(c.days31to60)}</td><td class="num">${rupees(c.days61to90)}</td><td class="num">${rupees(c.over90)}</td>
      <td class="num">${Number(c.overdue) ? `<b class="acc-red">${rupees(c.overdue)}</b>` : rupees(0)}</td><td class="num"><b>${rupees(c.balance)}</b></td></tr>`,
    emptyTitle: 'Nothing outstanding', emptyText: 'What each client still owes on issued invoices, split by how old the invoice is.'
  });
}

/* ---------- GST summary ---------- */

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function gstPage(box, q) {
  const fy = /^\d{2}-\d{2}$/.test(q.get('fy') || '') ? q.get('fy') : '';
  const [head, r] = await Promise.all([accountsHead('gst'), get('/api/accounts/gst-summary' + query({ fy }))]);
  const start = Number(r.current.slice(0, 2));
  const years = [0, 1, 2].map((n) => `${String((start - n + 100) % 100).padStart(2, '0')}-${String((start - n + 101) % 100).padStart(2, '0')}`);
  const t = r.totals;
  box.innerHTML = head +
    `<div class="filters acc-filters"><span class="toggle">${years.map((y) => `<a class="${y === r.financialYear ? 'on' : ''}" href="#accounts/gst?fy=${y}">FY 20${y}</a>`).join('')}</span>
      <span class="acc-action">${exportButton(r.financialYear)}</span></div>` +
    (r.months.length ? '<div class="acc-gst">' + table(['Month', 'Invoices', 'Taxable', 'CGST', 'SGST', 'IGST', 'Round off', 'Total'], [...r.months.map((m) => `<tr>
      <td>${MONTH[Number(m.month.slice(5)) - 1]} ${m.month.slice(0, 4)}</td><td>${esc(m.invoices)}</td><td class="num">${rupees(m.taxable)}</td><td class="num">${rupees(m.cgst)}</td>
      <td class="num">${rupees(m.sgst)}</td><td class="num">${rupees(m.igst)}</td><td class="num">${rupees(m.roundOff)}</td><td class="num">${rupees(m.total)}</td></tr>`),
    `<tr class="acc-sum"><td><b>Total</b></td><td><b>${esc(t.invoices)}</b></td><td class="num"><b>${rupees(t.taxable)}</b></td><td class="num"><b>${rupees(t.cgst)}</b></td>
      <td class="num"><b>${rupees(t.sgst)}</b></td><td class="num"><b>${rupees(t.igst)}</b></td><td class="num"><b>${rupees(t.roundOff)}</b></td><td class="num"><b>${rupees(t.total)}</b></td></tr>`]) + '</div>'
      : emptyState(`No GST in FY 20${r.financialYear}`, 'Taxable value, CGST, SGST and IGST per month from issued invoices, less credit notes and plus debit notes.'));
}
