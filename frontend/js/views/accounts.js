/*
 * Accounts (PRD 12): GST invoices and quotations on a Swipe-style form, receipts with TDS, credit and debit notes,
 * expenses, outstanding with ageing, the monthly GST summary, the auditor's Excel workbook. BECQ's own details (name, GSTIN, bank) come from Settings. The server works out every figure; the form only previews them.
 */
import {
  $, $$, PAGE_SIZE, ApiError, MODALITIES, api, badge, busy, closeModal, daysBetween, empty, esc, field, fmtDate, get, input, labelTables, modal, onClick,
  options, pageHead, pager, searchBox, plural, post, printHtml, put, query, reasonField, requireReason, select, table, textarea, toast, today, debounce
} from '../core.js';
import { amountInWordsInr, invoiceTotals, rupees } from '../money.js';
import { clientPicker, go, load } from './shared.js';

export function accountsPage(box, { params, query: q }) {
  const [page, id, sub] = params;
  if (page === 'new') return load(box, () => docForm(box, 'invoice', null, q));
  if (page === 'invoice' && id && sub === 'edit') return load(box, () => docForm(box, 'invoice', id, q));
  if (page === 'invoice' && id) return load(box, () => listPage(box, Number(id) || id, q.get('print') === '1'));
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
  DRAFT: ['Draft', 'grey'], UNPAID: ['Pending', 'amber'], PART_PAID: ['Partly paid', 'blue'], PAID: ['Paid', 'green'],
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

const TABS = [['', 'Invoices', 'invoices'], ['quotations', 'Quotations', 'quotations'], ['receipts', 'Receipts'],
  ['outstanding', 'Outstanding', 'outstanding'], ['notes', 'Credit / debit notes'], ['expenses', 'Expenses'], ['gst', 'GST summary']];

/** The tabs; counts appear beside Invoices, Quotations and Outstanding when known. */
const tabs = (current, counts = null) => `<div class="tabs acc-tabs">${TABS.map(([key, label, count]) =>
  `<a class="${key === current ? 'on' : ''}" href="#accounts${key ? '/' + key : ''}">${label}${count && counts ? ` <span class="acc-count">${esc(counts[count])}</span>` : ''}</a>`).join('')}</div>`;

/** "Accounts", its line and the tabs with their counts, as on every list tab. */
async function accountsHead(current) {
  const counts = await get('/api/accounts/counts');
  return pageHead('Accounts') + tabs(current, counts);
}

/** An empty tab: a ₹ mark, what goes here, and the button to start. */
const emptyState = (title, action = '') => `<div class="acc-empty"><div class="acc-empty-mark">₹</div><b>${esc(title)}</b>${action}</div>`;

/**
 * A searchable list: the search box, "x of y", the add button on the right once there are rows (an empty list shows it
 * in its empty state instead), and the table or the empty state.
 * Searching filters the rows already loaded, by the text each row offers.
 */
/** The rows of one page and the pager under them; the page number is kept inside what there is. */
function paged(list, rows, state, columns, row, redraw) {
  state.page = Math.min(Math.max(1, state.page), Math.ceil(rows.length / PAGE_SIZE));
  list.innerHTML = `<div class="wide-list">${table(columns(), rows.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE).map(row))}</div>` +
    pager({ total: rows.length, pageSize: PAGE_SIZE, page: state.page });
  onClick(list, '[data-go]', (button) => { state.page = Number(button.dataset.go); redraw(); });
}

function listView(box, { rows, placeholder, columns, row, text, emptyTitle, action = '', className = '' }) {
  box.insertAdjacentHTML('beforeend', `<div class="filters acc-filters">${searchBox(placeholder)}
    <span class="sub" data-count></span>${action && rows.length ? `<span class="acc-action">${action}</span>` : ''}</div><div class="acc-list ${className}" data-list></div>`);
  const list = $('[data-list]', box);
  const search = $('[data-search]', box);
  const state = { page: 1 };
  const draw = () => {
    const words = search.value.trim().toLowerCase();
    const shown = words ? rows.filter((r) => text(r).toLowerCase().includes(words)) : rows;
    $('[data-count]', box).textContent = `${shown.length} of ${rows.length}`;
    list.innerHTML = !rows.length ? emptyState(emptyTitle, action)
      : empty('Nothing matches the search');
    if (shown.length) paged(list, shown, state, () => columns, row, draw);
  };
  search.addEventListener('input', debounce(() => { state.page = 1; draw(); }, 150));
  draw();
  return { list, draw };
}

/* ---------- Invoices: the Swipe-style list ---------- */

const addInvoice = '<a class="btn pri" href="#accounts/new" data-new>+ Create Invoice</a>';

/** The question every new invoice starts with, asked in a popup over the page that is open. */
function askGst(chosen) {
  modal({
    title: 'Create invoice',
    body: `<p class="sub">Is this invoice with GST or without GST?</p><div class="acc-choose-row">
      <label class="acc-choice"><input type="radio" name="gst" value="1" checked><b>With GST</b></label>
      <label class="acc-choice"><input type="radio" name="gst" value="0"><b>Without GST</b></label></div>`,
    submit: 'Continue',
    onSubmit: async () => { chosen(document.querySelector('#modal input[name="gst"]:checked').value); }
  });
}
const OPEN_STATUSES = new Set(['UNPAID', 'PART_PAID', 'OVERDUE']);
/** The status tabs over the invoice list, as Swipe has them. */
const STATUS_TABS = [
  ['all', 'All', () => true],
  ['pending', 'Pending', (i) => OPEN_STATUSES.has(i.paymentStatus)],
  ['paid', 'Paid', (i) => i.paymentStatus === 'PAID'],
  ['cancelled', 'Cancelled', (i) => i.status === 'CANCELLED'],
  ['drafts', 'Drafts', (i) => i.status === 'DRAFT']];
const PERIODS = { all: 'All time', month: 'This month', year: 'This year', fy: 'This financial year' };

/** The Indian calendar day of a point in time, as YYYY-MM-DD. */
const istDay = (instant) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
/** "Today, 10:52 AM", "Yesterday, 5:51 PM" or "1 Dec 2026, 9:05 AM". */
function createdLabel(instant) {
  if (!instant) return '';
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(instant)).toUpperCase();
  const gap = daysBetween(istDay(instant), today());
  return `${gap === 0 ? 'Today' : gap === 1 ? 'Yesterday' : fmtDate(istDay(instant))}, ${time}`;
}
/** Whether an invoice date falls in the chosen period. */
function inPeriod(date, period) {
  const now = today();
  if (period === 'month') return date.slice(0, 7) === now.slice(0, 7);
  if (period === 'year') return date.slice(0, 4) === now.slice(0, 4);
  if (period === 'fy') {
    const y = Number(now.slice(0, 4)) - (Number(now.slice(5, 7)) < 4 ? 1 : 0);
    return date >= `${y}-04-01` && date <= `${y + 1}-03-31`;
  }
  return true;
}
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '₹';

/**
 * The invoice list as BECQ uses it on Swipe: status tabs with counts, search, a period, sortable amount, bill number and
 * date, the customer with their phone, and Total, Paid and Pending for the invoices shown. A row opens the invoice in
 * a side panel; openId opens one straight away, as when an invoice link is followed.
 */
async function listPage(box, openId = null, print = false) {
  const [head, r] = await Promise.all([accountsHead(''), get('/api/accounts/invoices')]);
  const rows = r.items;
  const state = { tab: 'all', period: 'all', sort: null, dir: 1, page: 1 };
  // Create Invoice asks here, on this page, and only then opens the form.
  box.addEventListener('click', (e) => {
    const link = e.target.closest('a[href="#accounts/new"]');
    if (!link) return;
    e.preventDefault();
    askGst((gst) => go(`accounts/new?gst=${gst}`));
  });
  box.innerHTML = head + `<div class="acc-sw-list">
    <div class="acc-sw-listhead"><div class="acc-sw-status" role="tablist"></div>${r.canManage ? `<span class="acc-action">${addInvoice}</span>` : ''}</div>
    <div class="filters acc-filters">${searchBox('Search by invoice no, customer, phone or request…')}
      <select data-period aria-label="Period">${options(PERIODS, 'all')}</select><span class="sub" data-count></span></div>
    <div class="acc-bulk" data-bulk hidden><b data-chosen></b>
      <button type="button" class="btn sm" data-bulk-download>Download PDF</button>
      ${r.canManage ? '<button type="button" class="btn sm danger" data-bulk-delete>Delete</button>' : ''}
      <button type="button" class="btn sm quiet" data-bulk-clear>Clear</button></div>
    <div class="acc-list acc-invoices" data-list></div><div class="acc-sw-sums" data-sums></div></div>`;
  const list = $('[data-list]', box);
  // Ticked invoices, kept to the ones on screen.
  const chosen = new Set();
  let shownIds = [];
  const pageIds = () => $$('[data-pick-row]', list).map((c) => Number(c.dataset.pickRow));
  const showBulk = () => {
    const bar = $('[data-bulk]', box);
    bar.hidden = !chosen.size;
    $('[data-chosen]', bar).textContent = `${chosen.size} selected`;
    const del = $('[data-bulk-delete]', bar);
    if (del) {
      const drafts = rows.filter((i) => chosen.has(i.id) && i.status === 'DRAFT').length;
      del.disabled = !drafts;
      del.title = drafts ? '' : 'Only drafts can be deleted; cancel an issued invoice instead';
    }
    const all = $('[data-pick-all]', list);
    if (all) {
      const ids = pageIds();
      const n = ids.filter((id) => chosen.has(id)).length;
      all.checked = n > 0 && n === ids.length;
      all.indeterminate = n > 0 && n < ids.length;
    }
  };
  const search = $('[data-search]', box);
  const period = $('[data-period]', box);
  const byPeriod = () => rows.filter((i) => inPeriod(i.invoiceDate, state.period));
  const sortHead = (key, label) => `<button type="button" class="acc-sort${state.sort === key ? ' on' : ''}" data-sort="${key}">${label}<span aria-hidden="true">${state.sort === key ? (state.dir > 0 ? '▲' : '▼') : '⇅'}</span></button>`;
  const SORTS = { amount: (i) => Number(i.total), bill: (i) => i.invoiceNo || '', date: (i) => i.invoiceDate + (i.createdAt || '') };

  const draw = () => {
    const pool = byPeriod();
    $('.acc-sw-status', box).innerHTML = STATUS_TABS.map(([key, label, test]) => {
      const n = pool.filter(test).length;
      return `<button type="button" role="tab" aria-selected="${key === state.tab}" class="${key === state.tab ? 'on' : ''}" data-tab="${key}">${label}${n ? ` <span class="acc-count">${n}</span>` : ''}</button>`;
    }).join('');
    const words = search.value.trim().toLowerCase();
    let shown = pool.filter(STATUS_TABS.find(([key]) => key === state.tab)[2]);
    if (words) shown = shown.filter((i) => [i.invoiceNo, i.clientName, i.clientCity, i.clientPhone, i.requestNo].join(' ').toLowerCase().includes(words));
    if (state.sort) {
      const value = SORTS[state.sort];
      shown = [...shown].sort((a, b) => (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0) * state.dir);
    }
    $('[data-count]', box).textContent = `${shown.length} of ${rows.length}`;
    shownIds = shown.map((i) => i.id);
    [...chosen].forEach((id) => { if (!shownIds.includes(id)) chosen.delete(id); });
    if (!rows.length) {
      list.innerHTML = emptyState('No invoices yet', r.canManage ? addInvoice : '');
    } else if (!shown.length) {
      list.innerHTML = empty(words ? 'Nothing matches the search' : 'No invoices here');
    } else {
      paged(list, shown, state, () => ['<input type="checkbox" class="acc-pick" data-pick-all aria-label="Select all invoices on this page">',
        sortHead('amount', 'Amount'), 'Status', 'Mode', sortHead('bill', 'Bill #'), 'Customer', sortHead('date', 'Date<small>Created time</small>'), 'Actions'],
        (i) => `<tr data-open="${i.id}" tabindex="0"${chosen.has(i.id) ? ' class="picked"' : ''}>
          <td class="acc-pick-cell"><input type="checkbox" class="acc-pick" data-pick-row="${i.id}"${chosen.has(i.id) ? ' checked' : ''} aria-label="Select ${esc(i.invoiceNo || 'draft')}"></td>
          <td class="acc-sw-amount">${rupees(i.total)}</td>
          <td>${paymentBadge(i.paymentStatus)}</td>
          <td>${esc(MODES[i.mode] || '')}</td>
          <td><b>${esc(i.invoiceNo || 'Draft')}</b>${i.requestNo ? `<small>${esc(i.requestNo)}</small>` : ''}</td>
          <td><b class="acc-sw-cust">${esc(i.clientName)}</b><small>${esc(i.clientPhone || i.clientCity || '')}</small></td>
          <td>${fmtDate(i.invoiceDate)}<small>${esc(createdLabel(i.createdAt))}</small></td>
          <td class="acc-sw-more"><button type="button" class="btn sm quiet" data-menu="${i.id}" aria-label="More for ${esc(i.invoiceNo || 'draft')}">•••</button></td></tr>`, draw);
    }
    // Total, Paid and Pending of the issued invoices shown; drafts and cancelled ones owe nothing.
    const live = shown.filter((i) => i.status === 'ISSUED');
    const sum = (k) => live.reduce((s, i) => s + Number(i[k] || 0), 0);
    $('[data-sums]', box).innerHTML = rows.length ? `<span class="acc-pill">Total <b>${rupees(sum('total'))}</b></span>
      <span class="acc-pill green">Paid <b>${rupees(sum('settled'))}</b></span><span class="acc-pill amber">Pending <b>${rupees(live.reduce((s, i) => s + Math.max(Number(i.balance || 0), 0), 0))}</b></span>` : '';
    showBulk();
  };

  const reopen = (id) => load(box, () => listPage(box, id));
  // On the list's own element: #view stays across pages, so a listener there would outlive this page.
  list.addEventListener('change', (e) => {
    const one = e.target.closest('[data-pick-row]');
    if (one) {
      const id = Number(one.dataset.pickRow);
      if (one.checked) chosen.add(id); else chosen.delete(id);
      one.closest('tr').classList.toggle('picked', one.checked);
    } else if (e.target.closest('[data-pick-all]')) {
      const on = e.target.checked;
      pageIds().forEach((id) => { if (on) chosen.add(id); else chosen.delete(id); });
      $$('[data-pick-row]', list).forEach((c) => { c.checked = on; c.closest('tr').classList.toggle('picked', on); });
    }
    showBulk();
  });
  $('.acc-sw-list', box).addEventListener('click', (e) => {
    if (e.target.closest('.acc-pick-cell, [data-pick-all]')) return;
    if (e.target.closest('[data-bulk-clear]')) { chosen.clear(); draw(); return; }
    const download = e.target.closest('[data-bulk-download]');
    if (download) { busy(download, () => printInvoices(shownIds.filter((id) => chosen.has(id)))); return; }
    if (e.target.closest('[data-bulk-delete]')) { deleteDrafts(rows.filter((i) => chosen.has(i.id)), () => reopen(null)); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; state.page = 1; draw(); return; }
    const sort = e.target.closest('[data-sort]');
    if (sort) {
      state.dir = state.sort === sort.dataset.sort ? -state.dir : 1;
      state.sort = sort.dataset.sort;
      draw();
      return;
    }
    const menu = e.target.closest('[data-menu]');
    if (menu) { rowMenu(menu, rows.find((i) => i.id === Number(menu.dataset.menu)), r.canManage, reopen); return; }
    const row = e.target.closest('[data-open]');
    if (row && !e.target.closest('a, button')) openInvoice(Number(row.dataset.open), { reopen });
  });
  list.addEventListener('keydown', (e) => {
    const row = e.target.closest('[data-open]');
    if (row && e.key === 'Enter') openInvoice(Number(row.dataset.open), { reopen });
  });
  search.addEventListener('input', debounce(() => { state.page = 1; draw(); }, 150));
  period.addEventListener('change', () => { state.period = period.value; state.page = 1; draw(); });
  draw();
  if (openId) await openInvoice(openId, { reopen, print });
}

/**
 * The ••• menu of a row: see or print the invoice; a draft can be edited or deleted. An issued invoice is never edited or
 * deleted, only cancelled, so its number stays used.
 */
function rowMenu(button, inv, canManage, reopen) {
  closeMenus();
  const draft = inv.status === 'DRAFT';
  const items = [['view', 'View'], ['print', 'Print'],
    ...(canManage && draft ? [['edit', 'Edit'], ['delete', 'Delete']] : []),
    ...(canManage && inv.status === 'ISSUED' ? [['cancel', 'Cancel invoice']] : [])];
  const menu = popMenu(button, items);
  menu.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (!pick) return;
    closeMenus();
    const key = pick.dataset.pick;
    if (key === 'edit') { go(`accounts/invoice/${inv.id}/edit`); return; }
    const full = await get(`/api/accounts/invoices/${inv.id}`);
    if (key === 'view') viewDocument(full);
    else if (key === 'print') printHtml(documentHtml(full));
    else if (key === 'delete') deleteDraft(full, () => reopen(null));
    else if (key === 'cancel') cancelInvoice(full, () => reopen(null));
  });
}

/** Many invoices printed one after another, one per page: the browser's "Save as PDF" makes one file of them. */
async function printInvoices(ids) {
  const all = await Promise.all(ids.map((id) => get(`/api/accounts/invoices/${id}`)));
  printHtml(all.map((inv) => `<div class="acc-batch-page">${documentHtml(inv)}</div>`).join(''));
}

/** Deletes the chosen drafts; issued invoices are left, since only a draft can be deleted. */
function deleteDrafts(chosen, done) {
  const drafts = chosen.filter((i) => i.status === 'DRAFT');
  const kept = chosen.length - drafts.length;
  modal({
    title: `Delete ${plural(drafts.length, 'draft')}?`, submit: 'Delete', danger: true,
    body: `<p class="sub">Drafts have no number, so nothing is lost from the books.${kept ? ` ${plural(kept, 'issued invoice')} will stay: an issued invoice can only be cancelled.` : ''}</p>`,
    onSubmit: async () => {
      for (const d of drafts) {
        const { version } = await get(`/api/accounts/invoices/${d.id}`);
        await remove(`/api/accounts/invoices/${d.id}?version=${version}`);
      }
      toast(`${plural(drafts.length, 'draft')} deleted`);
      done();
    }
  });
}

/** A small menu under a button; a click anywhere else closes it. */
function popMenu(button, items) {
  const menu = document.createElement('div');
  menu.className = 'acc-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = items.map(([key, label]) => `<button type="button" role="menuitem" data-pick="${key}"${key === 'cancel' || key === 'delete' ? ' class="bad"' : ''}>${esc(label)}</button>`).join('');
  document.body.append(menu);
  const at = button.getBoundingClientRect();
  menu.style.top = `${Math.min(at.bottom + 4, window.innerHeight - menu.offsetHeight - 8)}px`;
  menu.style.left = `${Math.max(8, at.right - menu.offsetWidth)}px`;
  setTimeout(() => document.addEventListener('mousedown', function away(e) {
    if (menu.contains(e.target)) return;
    document.removeEventListener('mousedown', away);
    menu.remove();
  }), 0);
  const first = $('button', menu);
  if (first) first.focus();
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.remove(); button.focus(); } });
  return menu;
}
const closeMenus = () => $$('.acc-menu').forEach((m) => m.remove());

/* ---------- Receipts ---------- */

async function receiptsPage(box) {
  const [head, rows] = await Promise.all([accountsHead('receipts'), get('/api/accounts/receipts')]);
  box.innerHTML = head;
  listView(box, {
    rows, placeholder: 'Search receipts…', className: 'acc-receipts',
    columns: ['Receipt No', 'Date', 'Invoice No', 'Client Name', 'Amount', 'TDS', 'Mode', 'Reference'],
    text: (r) => [r.receiptNo, r.invoiceNo, r.clientName, r.reference, MODES[r.mode]].join(' '),
    row: (r) => `<tr${r.reversedAt ? ' class="acc-reversed"' : ''}><td><b>${esc(r.receiptNo)}</b>${reversedMark(r)}</td><td>${fmtDate(r.receiptDate)}</td><td><a href="#accounts/invoice/${r.invoiceId}"><b>${esc(r.invoiceNo)}</b></a></td>
      <td>${esc(r.clientName)}</td><td class="num">${rupees(r.amount)}</td><td class="num">${rupees(r.tds)}</td><td>${esc(MODES[r.mode] || r.mode)}</td>
      <td>${esc(r.reference || '–')}${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td></tr>`,
    emptyTitle: 'No receipts yet'
  });
}

/* ---------- Invoice and quotation form (Swipe layout) ---------- */

/** The nine QA services offered on every Particulars box; anything else can still be typed. */
const particularsList = `<datalist id="acc-particulars">${Object.values(MODALITIES).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>`;

const lineRow = (l = {}) => `<tr data-line>
  <td><input data-k="description" list="acc-particulars" value="${esc(l.description || '')}" maxlength="300" aria-label="Particulars" placeholder="Select or type a service">${l.equipmentId ? `<input type="hidden" data-k="equipmentId" value="${esc(l.equipmentId)}">` : ''}</td>
  <td><input data-k="sacCode" value="${esc(l.sacCode || '')}" maxlength="8" inputmode="numeric" aria-label="HSN/SAC"></td>
  <td><input data-k="quantity" type="number" min="0.01" step="0.01" value="${esc(l.quantity ?? 1)}" aria-label="Quantity"></td>
  <td><input data-k="unitPrice" type="number" min="0" step="0.01" value="${esc(l.unitPrice ?? '')}" aria-label="Unit price" placeholder="0.00"></td>
  <td><input data-k="discountPct" type="number" min="0" max="100" step="0.01" value="${esc(l.discountPct ?? 0)}" aria-label="Discount %"></td>
  <td class="num" data-net>–</td><td class="num" data-tax>–</td><td class="num" data-total>–</td>
  <td><button type="button" class="btn sm quiet" data-drop aria-label="Remove item">✕</button></td></tr>`;

/** The GST type the form shows. It is not chosen: the client's state (the first two digits of its GSTIN) decides it. */
const gstType = (igst) => igst ? 'IGST' : 'CGST + SGST';

/**
 * The invoice or quotation form, laid out like Swipe's: number and Save on top; the customer beside the dates; the
 * items with net amount, tax and total per line, the GST rate and the GST type; notes and terms on the left; totals,
 * bank, payment and signatory on the right; Save as Draft, Save and Print and Save at the bottom.
 * GST type: the client GSTIN's first two digits are its state. Same state as BECQ: CGST + SGST; another state: IGST.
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
  // A new invoice starts by asking: with GST or without it.
  const choice = q.get('gst');
  if (!quote && !existing && choice !== '1' && choice !== '0') {
    // Reached from another page with a client or request in the link: ask the same way.
    box.innerHTML = pageHead('Create Invoice', '<a class="btn" href="#accounts">Back</a>');
    askGst((gst) => go(`accounts/new?${new URLSearchParams([...q.entries()].filter(([k]) => k !== 'gst').concat([['gst', gst]]))}`));
    return;
  }
  const withGst = quote || (existing ? existing.withGst !== false : choice === '1');
  let client = null;
  const wantClient = existing ? existing.clientId : /^\d+$/.test(q.get('client') || '') ? q.get('client') : null;
  if (wantClient) client = await get(`/api/clients/${wantClient}`);
  const wantRequest = !quote && (existing ? existing.requestId : /^\d+$/.test(q.get('request') || '') ? Number(q.get('request')) : null);
  const title = quote ? (existing ? 'Edit Quotation' : 'Create Quotation') : existing ? 'Edit Invoice' : 'Create Invoice';
  const dateName = quote ? 'quoteDate' : 'invoiceDate';
  const number = existing ? existing.quoteNo : 'Given on save';
  const cancelHref = existing ? `#accounts/${page}/${existing.id}` : quote ? '#accounts/quotations' : '#accounts';
  // Same state as BECQ → CGST + SGST; other state → IGST. The GSTIN typed on an invoice decides; a quotation uses the client's state.
  let form = null;
  const stateOf = (gstin) => /^\d{2}/.test(gstin || '') ? gstin.slice(0, 2) : null;
  const decideIgst = () => {
    if (!withGst) return false;
    const typed = form && form.elements.clientGstin ? form.elements.clientGstin.value.trim() : null;
    const code = stateOf(typed) || (client ? stateOf(client.gstin) || client.stateCode : null);
    return !!code && code !== profile.companyStateCode;
  };
  let igst = withGst && (existing ? !existing.intraState : decideIgst());
  const bank = profile.bankName ? `${esc(profile.bankName)}${profile.bankAccount ? ` (${esc(profile.bankAccount)})` : ''}` : '';

  box.innerHTML = `<form class="form acc-sw${withGst ? '' : ' acc-nogst'}" novalidate>
    <div class="acc-sw-top">
      <a class="acc-sw-back" href="${cancelHref}" aria-label="Back">←</a>
      <div class="acc-sw-title"><h1>${title}</h1><small>${esc(profile.companyName || 'BECQ')}</small></div>
      ${quote ? `<div class="acc-sw-no" title="The quotation number"><span>QT/</span><b>${esc(number)}</b></div>` : ''}
      <span class="grow"></span>
      <button type="submit" class="btn pri" data-save="issue">Save →</button>
    </div>

    <div class="acc-sw-row">
      <section class="acc-sw-card acc-sw-customer">
        <div class="acc-sw-cardhead"><b>Select Customer <i>*</i></b>${existing && !quote ? '' : '<a href="#clients/new">+ Create Customer</a>'}</div>
        ${field('clientId', 'Customer', '<div data-client></div>')}
        <div class="acc-sw-who" data-who></div>
        ${quote || withGst ? '' : `<div class="acc-sw-gstin">${field('noGstReason', 'Reason for no GST', input('noGstReason', existing ? existing.noGstReason || '' : '', 'maxlength="500"'), { required: true })}</div>`}
        ${quote || !withGst ? '' : `<div class="acc-sw-gstin">${field('clientGstin', 'Client GSTIN', input('clientGstin', existing ? existing.billGstin || '' : client ? client.gstin || '' : '', 'maxlength="15" autocapitalize="characters" placeholder="33AABCB1234F1Z5"'), { required: true })}</div>`}
        ${quote ? '' : `<input type="hidden" name="requestId" value="${wantRequest ? esc(wantRequest) : ''}">
        <div class="acc-sw-wide" data-billable hidden>${field('billRequest', 'Completed request to bill', '<select name="billRequest" id="f-billRequest"></select>')}</div>`}
      </section>
      <section class="acc-sw-card acc-sw-dates">
        ${field(dateName, quote ? 'Quotation Date' : 'Invoice Date', input(dateName, existing ? existing[dateName] : today(), `type="date" max="${today()}"`), { required: true })}
        ${quote ? field('validUntil', 'Valid Until', input('validUntil', existing ? existing.validUntil : '', 'type="date"'))
          : field('dueDate', 'Due Date', input('dueDate', existing ? existing.dueDate : '', 'type="date"'))}
        <div class="acc-sw-wide">${field('reference', 'Reference', input('reference', existing ? existing.reference || '' : '', 'maxlength="120" placeholder="PO number, letter reference etc. (optional)"'))}</div>
      </section>
    </div>

    <section class="acc-sw-card acc-sw-items">
      <div class="acc-sw-cardhead"><b>Products &amp; Services <i>*</i></b>
        <div class="acc-sw-tools">
          ${withGst ? `<label class="acc-sw-rate">GST %<input name="gstRate" id="f-gstRate" type="number" min="0" max="28" step="0.01" value="${esc(existing ? existing.gstRate : profile.gstRate)}" aria-label="GST %"></label>
          <span class="acc-gsttype" data-gsttype title="Decided by the state in the client's GSTIN">${gstType(igst)}</span>` : ''}
        </div></div>
      <div class="acc-lines"><table><thead><tr><th>Particulars</th><th>HSN/SAC</th><th>Quantity</th><th>Unit Price</th><th>Discount %</th>
        <th class="num">Net Amount</th><th class="num">Tax</th><th class="num">Total</th><th></th></tr></thead><tbody data-lines></tbody></table>${particularsList}</div>
      <div class="acc-sw-itemfoot"><button type="button" class="btn sm pri" data-add>+ Add Item</button>
        <label class="acc-sw-alldisc">Apply discount (%) to all items<input type="number" min="0" max="100" step="0.01" data-alldisc aria-label="Discount % for all items"></label>
        <span class="grow"></span><span class="sub" data-count></span></div>
      <div data-field="lines"><div class="err" role="alert"></div></div><div class="hint" data-unpriced></div>
      <div data-field="gstRate"><div class="err" role="alert"></div></div>
    </section>

    <div class="acc-sw-row acc-sw-bottom">
      <div class="acc-sw-left">
        <section class="acc-sw-card">${field('notes', 'Notes', textarea('notes', existing ? existing.notes || '' : '', 'rows="4" maxlength="2000" placeholder="Enter your notes, say thanks, or anything else"'))}</section>
        <section class="acc-sw-card">${field('terms', 'Terms & Conditions', textarea('terms', existing ? existing.terms || '' : profile.terms || '', 'rows="4" maxlength="2000"'))}</section>
      </div>
      <div class="acc-sw-right">
        <section class="acc-sw-totals" data-totals></section>
        <section class="acc-sw-card acc-sw-bank"><b>Select Bank</b>
          <div class="acc-sw-bankbox">${bank || '<i>No bank yet: add it in <a href="#settings">Settings</a></i>'}</div></section>
        ${quote ? '' : `<section class="acc-sw-card acc-sw-pay"><div class="acc-sw-cardhead"><b>Add payment</b>
            <label class="check"><input type="checkbox" data-full> Mark as fully paid</label></div>
          <div class="acc-sw-paygrid">
            ${field('payReference', 'Notes / UTR', input('payReference', '', 'maxlength="120" placeholder="Advance received, UTR number etc."'))}
            ${field('amount', 'Amount', input('amount', '0', 'type="number" min="0" step="0.01"'))}
            ${field('tds', 'TDS', input('tds', '0', 'type="number" min="0" step="0.01"'))}
            ${field('receiptDate', 'Payment Date', input('receiptDate', today(), `type="date" max="${today()}"`))}
            ${field('mode', 'Payment Mode', select('mode', options(MODES, 'UPI')))}
          </div><div data-field="payment"><div class="err" role="alert"></div></div></section>`}
        <section class="acc-sw-card acc-sw-sign"><b>Signature</b><div><small>For ${esc(profile.companyName || 'BECQ')}</small>${sealAndSign(profile)}<span>Authorized Signatory</span></div></section>
      </div>
    </div>

    <div class="acc-sw-bar"><a class="btn" href="${cancelHref}">Cancel</a><span class="grow"></span>
      ${quote ? '' : '<button type="button" class="btn" data-save="draft">Save as Draft</button>'}
      <button type="button" class="btn" data-save="print">Save and Print</button>
      <button type="button" class="btn pri" data-save="issue">Save →</button></div>
  </form>`;

  form = $('form', box);
  const rows = $('[data-lines]', form);
  const requestSelect = form.elements.requestId || null;
  const fullBox = $('[data-full]', form);
  let totals = invoiceTotals([], 0, !igst);

  const lines = () => $$('[data-line]', rows).map((tr) => {
    const v = (k) => { const el = $(`[data-k="${k}"]`, tr); return el ? el.value.trim() : ''; };
    return { description: v('description'), sacCode: v('sacCode') || null, equipmentId: num(v('equipmentId')), quantity: num(v('quantity')), unitPrice: num(v('unitPrice')), discountPct: num(v('discountPct')) || 0 };
  });
  const recompute = () => {
    const all = lines();
    const rate = withGst ? Number(form.elements.gstRate.value) || 0 : 0;
    $$('[data-line]', rows).forEach((tr, n) => {
      const net = invoiceTotals([all[n]], 0, true).taxable;
      const tax = Math.round(net * rate) / 100;
      $('[data-net]', tr).textContent = rupees(net);
      $('[data-tax]', tr).textContent = `${rupees(tax)}`;
      $('[data-total]', tr).textContent = rupees(net + tax);
    });
    totals = invoiceTotals(all, rate, !igst);
    const typeEl = $('[data-gsttype]', form);
    if (typeEl) typeEl.textContent = gstType(igst);
    const qty = all.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
    $('[data-count]', form).textContent = `Items: ${all.length}, Qty: ${Number(qty.toFixed(2))}`;
    $('[data-totals]', form).innerHTML = !withGst ? `<dl>
      <div><dt>Amount</dt><dd>${rupees(totals.taxable)}</dd></div>
      <div><dt>Round Off</dt><dd>${rupees(totals.roundOff)}</dd></div>
      <div class="acc-total"><dt>Total Amount</dt><dd>${rupees(totals.total)}</dd></div></dl>
      <p>${esc(amountInWordsInr(totals.total))}</p>` : `<dl>
      <div><dt>Taxable Amount</dt><dd>${rupees(totals.taxable)}</dd></div>
      ${igst ? `<div><dt>IGST ${rate}%</dt><dd>${rupees(totals.igst)}</dd></div>`
        : `<div><dt>CGST ${rate / 2}%</dt><dd>${rupees(totals.cgst)}</dd></div><div><dt>SGST ${rate / 2}%</dt><dd>${rupees(totals.sgst)}</dd></div>`}
      <div><dt>Total Tax</dt><dd>${rupees(totals.cgst + totals.sgst + totals.igst)}</dd></div>
      <div><dt>Round Off</dt><dd>${rupees(totals.roundOff)}</dd></div>
      <div class="acc-total"><dt>Total Amount</dt><dd>${rupees(totals.total)}</dd></div></dl>
      <p>${esc(amountInWordsInr(totals.total))}</p>`;
    if (fullBox && fullBox.checked) fillFull();
  };
  const fillFull = () => {
    const tds = Number(form.elements.tds.value) || 0;
    form.elements.amount.value = Math.max(0, totals.total - tds).toFixed(2);
  };
  const addLine = (l) => { rows.insertAdjacentHTML('beforeend', lineRow({ sacCode: quote ? profile.sacCode : '', ...l })); recompute(); };
  const setLines = (list) => { rows.innerHTML = ''; (list.length ? list : [{}]).forEach((l) => addLine(l)); };
  const showWho = () => {
    $('[data-who]', form).innerHTML = client ? `<span class="acc-avatar">${esc(initials(client.name))}</span><div><b>${esc(client.name)}</b>
      <small>${[client.gstin ? `GSTIN ${client.gstin}` : 'Unregistered', client.phone, [client.city, client.state].filter(Boolean).join(', ')].filter(Boolean).map(esc).join(' · ')}</small></div>` : '';
  };

  // Opened from a service request: bill that request and fill its items.
  const fillFromRequest = async (requestId) => {
    const r = await get(`/api/accounts/from-request/${requestId}`);
    setLines(r.lines);
    $('[data-unpriced]', form).textContent = r.lines.length ? 'Enter the price for each item.' : '';
    toast(`Items filled from ${r.requestNo}`);
  };
  // The client's completed requests that are not billed yet; choosing one fills the items from its reports.
  const offerRequests = async () => {
    const holder = $('[data-billable]', form);
    if (!holder || existing) return;
    const open = client ? await get('/api/accounts/billable' + query({ clientId: client.id })).catch(() => []) : [];
    holder.hidden = !open.length;
    const picker = $('[name="billRequest"]', holder);
    picker.innerHTML = '<option value="">Not for a request</option>' +
      open.map((r) => `<option value="${Number(r.id)}">${esc(r.requestNo)} · ${fmtDate(r.requestDate)}</option>`).join('');
    picker.value = open.some((r) => r.id === Number(form.elements.requestId.value)) ? form.elements.requestId.value : '';
    picker.onchange = async () => {
      form.elements.requestId.value = picker.value;
      if (picker.value) await fillFromRequest(Number(picker.value));
    };
  };
  const pickClient = async (c) => {
    client = c ? await get(`/api/clients/${c.id}`) : null;
    if (withGst && form.elements.clientGstin) form.elements.clientGstin.value = client && client.gstin ? client.gstin : '';
    // A request belongs to its client: another client means no request.
    if (requestSelect && !existing) requestSelect.value = '';
    offerRequests();
    igst = decideIgst();
    showWho();
    recompute();
  };

  clientPicker($('[data-client]', form), { preset: client, locked: !!existing && !quote, onPick: pickClient });
  showWho();
  if (existing) setLines(existing.lines);
  else if (wantRequest && client) { setLines([]); await fillFromRequest(wantRequest); }
  else setLines([]);
  offerRequests();

  rows.addEventListener('input', recompute);
  if (form.elements.gstRate) form.elements.gstRate.addEventListener('input', recompute);
  if (form.elements.clientGstin) form.elements.clientGstin.addEventListener('input', () => { igst = decideIgst(); recompute(); });
  onClick(form, '[data-add]', () => { addLine({}); $('[data-line]:last-child [data-k="description"]', rows).focus(); });
  $('[data-alldisc]', form).addEventListener('input', (e) => {
    $$('[data-k="discountPct"]', rows).forEach((el) => { el.value = e.target.value || 0; });
    recompute();
  });
  rows.addEventListener('click', (e) => {
    const drop = e.target.closest('[data-drop]');
    if (!drop) return;
    drop.closest('tr').remove();
    if (!$('[data-line]', rows)) addLine({});
    recompute();
  });
  if (fullBox) {
    fullBox.addEventListener('change', () => { if (fullBox.checked) fillFull(); });
    form.elements.tds.addEventListener('input', () => { if (fullBox.checked) fillFull(); });
    form.elements.amount.addEventListener('input', () => { fullBox.checked = false; });
  }

  const save = (how) => {
    const keys = quote ? ['quoteDate', 'validUntil', 'reference', 'notes', 'terms'] : ['invoiceDate', 'dueDate', 'reference', 'notes', 'terms'];
    const v = Object.fromEntries(keys.map((k) => [k, form.elements[k].value.trim() || null]));
    const common = { ...v, clientId: client ? client.id : null, lines: lines(), version: existing ? existing.version : null, gstRate: withGst ? num(form.elements.gstRate.value) : null };
    const paid = !quote && how !== 'draft' && ((Number(form.elements.amount.value) || 0) + (Number(form.elements.tds.value) || 0)) > 0;
    const payment = paid ? { receiptDate: form.elements.receiptDate.value || null, amount: num(form.elements.amount.value) || 0, tds: num(form.elements.tds.value) || 0, mode: form.elements.mode.value, reference: form.elements.payReference.value.trim() || null } : null;
    const body = quote ? common : { ...common, requestId: num(requestSelect.value.trim()), issue: how !== 'draft', payment, withGst, clientGstin: withGst ? form.elements.clientGstin.value.trim().toUpperCase() || null : null, noGstReason: withGst ? null : form.elements.noGstReason.value.trim() || null };
    busy($(`.acc-sw-bar [data-save="${how}"]`, form), async () => {
      const r = existing ? await put(`${base}/${existing.id}`, body) : await post(base, body);
      toast(quote ? `Quotation ${r.quoteNo} saved` : r.invoiceNo ? `Invoice ${r.invoiceNo} saved` : 'Draft saved');
      go(`accounts/${page}/${r.id}${how === 'print' ? '?print=1' : ''}`);
    }, form);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); save('issue'); });
  $$('[data-save="issue"]', form).forEach((b) => b.addEventListener('click', (e) => { if (b.type !== 'submit') { e.preventDefault(); save('issue'); } }));
  onClick(form, '[data-save="draft"]', () => save('draft'));
  onClick(form, '[data-save="print"]', () => save('print'));
}

/* ---------- One invoice ---------- */

/** The logo printed at the top left of every document. Replace this file to change it. */
const DOC_LOGO = '/images/logo.png';

/** "33-TAMIL NADU", as Swipe prints the place of supply. */
const placeOfSupply = (code, state) => `${code || ''}-${String(state || '').toUpperCase()}`;

/** The company seal with the authorised signature over it, from Settings → Report settings & ULR. */
const sealAndSign = (c) => (c.sealImageId || c.signatureImageId ? `<div class="sw-stamp">${
  c.sealImageId ? `<img class="seal" src="/api/accounts/images/${Number(c.sealImageId)}" alt="Company seal">` : ''}${
  c.signatureImageId ? `<img class="sign" src="/api/accounts/images/${Number(c.signatureImageId)}" alt="Authorised signature">` : ''}</div>` : '');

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
        ${companyLines.map((x) => `<p>${esc(x)}</p>`).join('')}
        ${c.phone ? `<p>Ph: ${esc(c.phone)}</p>` : ''}${c.email ? `<p>${esc(c.email)}</p>` : ''}</div>
      <div class="sw-bill"><h4>Bill To:</h4><b>${esc(bill.name)}</b>
        <p>GSTIN: ${bill.gstin ? esc(bill.gstin) : 'Unregistered'}</p>${bill.phone ? `<p>Ph: ${esc(bill.phone)}</p>` : ''}${bill.email ? `<p>${esc(bill.email)}</p>` : ''}
        ${bill.address ? `<p>${esc(bill.address)}</p>` : ''}</div>
      <dl class="sw-keys">${[...keys, ['SAC', sacs]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(k)}:</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    </section>
    <table class="sw-items"><thead><tr><th>#</th><th>Item</th><th class="sw-sac">HSN/SAC</th><th class="num">Amount</th></tr></thead>
      <tbody>${lines.map((l, n) => {
        const detail = Number(l.quantity) !== 1 || Number(l.discountPct) ? `<small>${esc(l.quantity)} × ${rupees(l.unitPrice)}${Number(l.discountPct) ? ` less ${esc(l.discountPct)}%` : ''}</small>` : '';
        return `<tr><td>${n + 1}</td><td><b>${esc(l.description)}</b>${detail}</td><td class="sw-sac">${esc(l.sacCode || '-')}</td><td class="num">${rupees(l.amount).slice(1)}</td></tr>`;
      }).join('')}</tbody></table>
    <div class="sw-end">
    <section class="sw-totals">
      <dl><div><dt>Taxable Amount</dt><dd>${rupees(money.taxable)}</dd></div>
        ${!Number(money.gstRate) ? '' : money.intraState
          ? `<div><dt>CGST ${pct(half)}</dt><dd>${rupees(money.cgst)}</dd></div><div><dt>SGST ${pct(half)}</dt><dd>${rupees(money.sgst)}</dd></div>`
          : `<div><dt>IGST ${pct(money.gstRate)}</dt><dd>${rupees(money.igst)}</dd></div>`}
        ${Number(money.roundOff) ? `<div><dt>Round Off</dt><dd>${rupees(money.roundOff)}</dd></div>` : ''}
        <div class="sw-total"><dt>Total</dt><dd>${rupees(money.total)}</dd></div></dl>
    </section>
    <div class="sw-words"><span>Total Items / Qty : ${lines.length} / ${Number(qty.toFixed(2))}</span><span>Total amount (in words): ${esc(amountInWordsInr(money.total))}</span></div>
    ${payable ? `<div class="sw-payable"><span>${esc(payable[0])}:</span><b>${rupees(payable[1]).replace("₹", "₹ ")}</b></div>` : ''}
    <section class="sw-foot">
      <div>${bank}${notes ? `<div class="sw-block"><h4>Notes</h4><p>${esc(notes)}</p></div>` : ''}${terms ? `<div class="sw-block"><h4>Terms and Conditions</h4><p>${esc(terms)}</p></div>` : ''}</div>
      <div class="sw-sign"><p>For ${esc(c.companyName || 'BECQ')}</p>${sealAndSign(c)}<p class="sw-signatory">Authorized Signatory</p></div>
    </section>
    <footer class="sw-page">This is a computer generated document.</footer>
    </div>
  </article>`;
}

/** The A4 tax invoice or quotation, the same on screen and on paper. */
function documentHtml(inv, kind = 'invoice') {
  const quote = kind === 'quotation';
  return swipeDocument({
    title: quote ? 'QUOTATION' : inv.withGst === false ? 'INVOICE' : 'TAX INVOICE',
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

/* ---------- One invoice, in a side panel over the list ---------- */

// Leaving the page closes the panel and any menu.
window.addEventListener('hashchange', () => { $$('#acc-drawer, .acc-menu').forEach((el) => el.remove()); });

const closeDrawer = () => {
  const open = $('#acc-drawer');
  if (!open) return;
  open.remove();
  closeMenus();
  if (/^#accounts\/invoice\/\d+$/.test(location.hash.split('?')[0])) history.replaceState(null, '', '#accounts');
};

/** Items as Swipe shows them in the panel: quantity, unit price with discount, net amount with tax, and the line total. */
function drawerItems(inv) {
  const rate = Number(inv.gstRate) || 0;
  return `<div class="acc-dr-items"><table><thead><tr><th>Particulars</th><th class="num">Quantity</th>
      <th class="num">Unit Price<small>Discount (%)</small></th><th class="num">Net Amount<small>Tax (%)</small></th><th class="num">Total</th></tr></thead>
    <tbody>${inv.lines.map((l) => {
      const tax = Math.round(Number(l.amount) * rate) / 100;
      return `<tr><td><b>${esc(l.description)}</b><small>${l.sacCode ? `SAC ${esc(l.sacCode)}` : 'No SAC'}</small></td>
        <td class="num">${esc(Number(l.quantity).toFixed(1))}</td>
        <td class="num">${rupees(l.unitPrice).slice(1)}<small>${esc(Number(l.discountPct || 0).toFixed(2))}%</small></td>
        <td class="num">${rupees(l.amount).slice(1)}<small>${rupees(tax).slice(1)} (${esc(rate)}%)</small></td>
        <td class="num"><b>${rupees(Number(l.amount) + tax).slice(1)}</b></td></tr>`;
    }).join('')}</tbody></table>
    <dl class="acc-dr-sum">
      <div><dt>Taxable Amount</dt><dd>${rupees(inv.taxable)}</dd></div>
      ${inv.intraState ? `<div><dt>CGST ${esc(Number(inv.gstRate) / 2)}%</dt><dd>${rupees(inv.cgst)}</dd></div><div><dt>SGST ${esc(Number(inv.gstRate) / 2)}%</dt><dd>${rupees(inv.sgst)}</dd></div>`
        : `<div><dt>IGST ${esc(Number(inv.gstRate))}%</dt><dd>${rupees(inv.igst)}</dd></div>`}
      ${Number(inv.roundOff) ? `<div><dt>Round Off</dt><dd>${rupees(inv.roundOff)}</dd></div>` : ''}
      <div class="acc-dr-total"><dt>Total Amount</dt><dd>${rupees(inv.total)}</dd></div>
      ${Number(inv.credits) || Number(inv.debits) ? `<div><dt>Credit / debit notes</dt><dd>${rupees(Number(inv.debits) - Number(inv.credits))}</dd></div>` : ''}
      ${Number(inv.settled) ? `<div><dt>Received (with TDS)</dt><dd>${rupees(inv.settled)}</dd></div>` : ''}
      ${Number(inv.advanceIn) ? `<div><dt>Advance adjusted</dt><dd>${rupees(inv.advanceIn)}</dd></div>` : ''}
      ${inv.status !== 'ISSUED' ? '' : Number(inv.advance) ? `<div class="acc-dr-pending"><dt>Advance with client</dt><dd>${rupees(inv.advance)}</dd></div>`
        : `<div class="acc-dr-pending"><dt>Amount Pending</dt><dd>${rupees(Math.max(Number(inv.balance), 0))}</dd></div>`}
    </dl></div>`;
}

/** A reversed receipt keeps its row: the badge, and the reason under it. */
const reversedMark = (r) => r.reversedAt ? ` ${badge('Reversed', 'grey')}<small>${esc(r.reverseReason)}${r.reversedBy ? ` · ${esc(r.reversedBy)}` : ''}</small>` : '';

/** Money received and credit or debit notes against the invoice. */
function drawerPayments(inv) {
  return (inv.receipts.length ? table(['Receipt No', 'Date', 'Amount', 'TDS', 'Mode', 'Reference', 'By', ''], inv.receipts.map((r) => `<tr${r.reversedAt ? ' class="acc-reversed"' : ''}><td><b>${esc(r.receiptNo)}</b>${r.alsoOn ? `<small>Also ${esc(r.alsoOn)}</small>` : ''}${reversedMark(r)}</td><td>${fmtDate(r.receiptDate)}</td>
      <td class="num">${rupees(r.amount)}</td><td class="num">${rupees(r.tds)}</td><td>${esc(MODES[r.mode] || r.mode)}</td><td>${esc(r.reference || '–')}${r.notes ? `<small>${esc(r.notes)}</small>` : ''}</td><td>${esc(r.by || '–')}</td>
      <td>${inv.canReverse && !r.reversedAt ? `<button type="button" class="btn sm quiet" data-reverse="${r.id}">Reverse</button>` : ''}</td></tr>`))
    : empty('No money received yet')) +
    (inv.advances.length ? `<h4 class="acc-dr-h">Advance</h4>${table(['Date', 'Amount', 'Invoice', 'By', ''], inv.advances.map((a) => `<tr${a.reversedAt ? ' class="acc-reversed"' : ''}>
      <td>${fmtDate(a.adjustDate)}${reversedMark(a)}</td><td class="num">${rupees(a.amount)}</td>
      <td>${a.direction === 'IN' ? 'From' : 'Adjusted on'} <a href="#accounts/invoice/${a.otherInvoiceId}"><b>${esc(a.otherInvoiceNo)}</b></a></td><td>${esc(a.by || '–')}</td>
      <td>${inv.canReverse && !a.reversedAt ? `<button type="button" class="btn sm quiet" data-unadjust="${a.id}">Reverse</button>` : ''}</td></tr>`))}` : '') +
    (inv.adjustments.length ? `<h4 class="acc-dr-h">Credit / debit notes</h4>${table(['Note No', 'Type', 'Date', 'Reason', 'Total', 'Status'], inv.adjustments.map((n) => `<tr>
      <td><a href="#accounts/note/${n.id}"><b>${esc(n.noteNo)}</b></a></td><td>${esc(KIND[n.kind])}</td><td>${fmtDate(n.noteDate)}</td><td>${esc(n.reason)}</td>
      <td class="num">${n.kind === 'CREDIT' ? '−' : ''}${rupees(n.total)}</td><td>${badge(...NOTE_STATUS[n.status])}</td></tr>`))}` : '');
}

/**
 * The invoice in a panel on the right, as on Swipe: number and status, Record ₹, Print and a ••• menu; the customer,
 * dates and amount; the items with tax; the bank and signatory. Payments lists the receipts and notes.
 * reopen(id) redraws the list behind it and opens the invoice again after a change.
 */
async function openInvoice(id, { reopen, print = false }) {
  const inv = await get(`/api/accounts/invoices/${encodeURIComponent(id)}`);
  $$('#acc-drawer').forEach((el) => el.remove());
  if (location.hash !== `#accounts/invoice/${inv.id}`) history.replaceState(null, '', `#accounts/invoice/${inv.id}`);
  const c = inv.company;
  const missing = !c.companyName || !c.gstin;
  const el = document.createElement('div');
  el.id = 'acc-drawer';
  el.innerHTML = `<aside class="acc-dr" tabindex="-1" role="dialog" aria-modal="true" aria-label="Invoice ${esc(inv.invoiceNo || 'draft')}">
    <header class="acc-dr-head"><button type="button" class="acc-dr-x" data-close aria-label="Close">✕</button>
      <h2>Invoice # ${esc(inv.invoiceNo || 'Draft')}</h2>${paymentBadge(inv.paymentStatus)}<span class="grow"></span>
      ${inv.canReceive ? '<button type="button" class="btn sm acc-dr-record" data-receive>Record ₹</button>' : ''}
      ${inv.canAdjustAdvance ? '<button type="button" class="btn sm" data-advance>Adjust advance</button>' : ''}
      ${inv.canEdit ? `<a class="btn sm" href="#accounts/invoice/${inv.id}/edit">Edit</a>` : ''}
      <button type="button" class="btn sm acc-dr-print" data-print>Print</button>
      <button type="button" class="btn sm quiet" data-more aria-label="More actions">•••</button></header>
    <div class="acc-dr-tabs" role="tablist"><button type="button" class="on" data-pane="details">Details</button>
      <button type="button" data-pane="payments">Payments${inv.receipts.length + inv.adjustments.length + inv.advances.length ? ` <span class="acc-count">${inv.receipts.length + inv.adjustments.length + inv.advances.length}</span>` : ''}</button></div>
    <div class="acc-dr-body">
      ${missing ? '<div class="note amber">BECQ\'s name or GSTIN is not set yet, so the printed invoice is incomplete. Add them in <a href="#settings">Settings</a>.</div>' : ''}
      ${inv.cancelReason ? `<div class="note">Cancelled: ${esc(inv.cancelReason)}</div>` : ''}
      ${inv.withGst === false && inv.noGstReason ? `<div class="note">Without GST: ${esc(inv.noGstReason)}</div>` : ''}
      <div data-pane-box="details">
        <section class="acc-dr-card acc-dr-who"><span class="acc-avatar">${esc(initials(inv.billName))}</span>
          <div class="acc-dr-whotext"><b>${esc(inv.billName)}</b>
            <div class="acc-dr-dates"><span>Invoice Date <b>${fmtDate(inv.invoiceDate)}</b></span><span>Due Date <b>${fmtDate(inv.dueDate)}</b></span>
              ${inv.requestNo ? `<span>Request <b>${esc(inv.requestNo)}</b></span>` : ''}${inv.reference ? `<span>Reference <b>${esc(inv.reference)}</b></span>` : ''}</div>
            <div class="acc-dr-big">${rupees(inv.total)}</div></div>
          <a class="acc-dr-link" href="#clients/${inv.clientId}">More ›</a></section>
        <section class="acc-dr-card">${drawerItems(inv)}</section>
        <section class="acc-dr-card acc-dr-rows">
          <div><span>Bank</span><div>${c.bankName ? `<b>${esc(c.bankName)}</b>${c.bankAccount ? ` (${esc(c.bankAccount)})` : ''}${c.bankIfsc ? `<small>IFSC ${esc(c.bankIfsc)}${c.bankBranch ? ` · ${esc(c.bankBranch)}` : ''}</small>` : ''}` : '<i>Not set: add it in <a href="#settings">Settings</a></i>'}</div></div>
          <div><span>Signature</span><div><small>For ${esc(c.companyName || 'BECQ')}</small>${sealAndSign(c)}<b>Authorized Signatory</b></div></div>
          ${inv.notes ? `<div><span>Notes</span><div class="acc-pre">${esc(inv.notes)}</div></div>` : ''}
          ${inv.terms ? `<div><span>Terms</span><div class="acc-pre">${esc(inv.terms)}</div></div>` : ''}
        </section>
      </div>
      <div data-pane-box="payments" hidden>${drawerPayments(inv)}</div>
    </div></aside>`;
  document.body.append(el);
  labelTables(el);
  const panel = $('.acc-dr', el);
  const again = () => reopen(inv.id);
  const doPrint = () => printHtml(documentHtml(inv));

  el.addEventListener('mousedown', (e) => { if (e.target === el) closeDrawer(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal') && !$('.acc-menu')) closeDrawer(); });
  onClick(el, '[data-close]', closeDrawer);
  onClick(el, '[data-print]', doPrint);
  onClick(el, '[data-pane]', (b) => {
    $$('[data-pane]', el).forEach((x) => x.classList.toggle('on', x === b));
    $$('[data-pane-box]', el).forEach((x) => { x.hidden = x.dataset.paneBox !== b.dataset.pane; });
  });
  onClick(el, '[data-receive]', () => recordPayment(inv, again));
  onClick(el, '[data-advance]', () => adjustAdvance(inv, again));
  onClick(el, '[data-unadjust]', (b) => reverseAdvance(inv.advances.find((a) => String(a.id) === b.dataset.unadjust), again));
  onClick(el, '[data-reverse]', (b) => reverseReceipt(inv.receipts.find((r) => String(r.id) === b.dataset.reverse), again));
  onClick(el, '[data-more]', (b) => {
    const items = [['view', 'View'], ['print', 'Print'], ...(inv.canEdit ? [['edit', 'Edit'], ['delete', 'Delete draft']] : []),
      ...(inv.canCancel ? [['CREDIT', 'Credit note'], ['DEBIT', 'Debit note'], ['cancel', 'Cancel invoice']] : [])];
    popMenu(b, items).addEventListener('click', (e) => {
      const pick = e.target.closest('[data-pick]');
      if (!pick) return;
      closeMenus();
      const key = pick.dataset.pick;
      if (key === 'view') viewDocument(inv);
      else if (key === 'print') doPrint();
      else if (key === 'edit') go(`accounts/invoice/${inv.id}/edit`);
      else if (key === 'CREDIT' || key === 'DEBIT') noteDialog(inv, key, again);
      else if (key === 'cancel') cancelInvoice(inv, again);
      else if (key === 'delete') deleteDraft(inv, () => { closeDrawer(); reopen(null); });
    });
  });
  panel.focus();
  if (print) doPrint();
}

/** The printed invoice in a large dialog, with Edit and Print, as Swipe's View. */
function viewDocument(inv) {
  closeModal();
  const back = document.activeElement;
  const el = document.createElement('div');
  el.id = 'modal';
  el.innerHTML = `<div class="dialog acc-viewer" role="dialog" aria-modal="true" aria-label="Invoice ${esc(inv.invoiceNo || 'draft')}">
    <div class="acc-viewer-head"><h3>Invoice #${esc(inv.invoiceNo || 'Draft')} <span class="sub">· ${fmtDate(inv.invoiceDate)}</span></h3><span class="grow"></span>
      ${inv.canEdit ? `<a class="btn sm" href="#accounts/invoice/${inv.id}/edit">Edit</a>` : ''}
      <button type="button" class="btn sm pri" data-print>Print</button><button type="button" class="btn sm quiet" data-close aria-label="Close">✕</button></div>
    <div class="acc-viewer-page">${documentHtml(inv)}</div></div>`;
  document.body.append(el);
  const close = () => { el.remove(); if (back && back.isConnected) back.focus(); };
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  onClick(el, '[data-close]', close);
  onClick(el, '[data-print]', () => printHtml(documentHtml(inv)));
  onClick(el, 'a[href]', () => el.remove());
  $('[data-print]', el).focus();
}

function recordPayment(inv, done) {
  // With other invoices of the client still owing, one payment can be spread over them: each gets its own amount and TDS.
  const others = inv.openInvoices || [];
  const name = (base, id) => others.length ? `${base}-${id}` : base;
  const money = (base, value) => input(base, value, 'type="number" min="0" step="0.01"');
  const part = (i) => `<div class="acc-split">${field(name('amount', i.id), `${i.invoiceNo} · ${rupees(i.balance)}`, money(name('amount', i.id), '0'))}
      ${field(name('tds', i.id), 'TDS (₹)', money(name('tds', i.id), '0'))}</div>`;
  modal({
    title: `Record payment for ${inv.invoiceNo}`, submit: 'Save payment',
    body: `<p class="sub">Balance ${rupees(inv.balance)}. Amount + TDS can't be more than that.</p>
      ${field('receiptDate', 'Date received', input('receiptDate', today(), `type="date" max="${today()}" min="${inv.invoiceDate}"`), { required: true })}
      ${field(name('amount', inv.id), 'Amount received (₹)', money(name('amount', inv.id), Number(inv.balance).toFixed(2)), { required: true })}
      ${field(name('tds', inv.id), 'TDS deducted (₹)', money(name('tds', inv.id), '0'))}
      ${others.length ? `<h4 class="acc-dr-h">Other unpaid invoices</h4>${others.map(part).join('')}` : ''}
      ${field('mode', 'Mode', select('mode', options(MODES, 'UPI')))}
      ${field('reference', 'UTR / cheque no.', input('reference', '', 'maxlength="120"'))}
      ${field('notes', 'Notes', input('notes', '', 'maxlength="500"'))}`,
    onSubmit: async (v) => {
      const saved = others.length
        ? await post('/api/accounts/receipts', {
          receiptDate: v.receiptDate, mode: v.mode, reference: v.reference, notes: v.notes,
          parts: [inv, ...others].map((i) => ({ invoiceId: i.id, amount: num(v[`amount-${i.id}`]) || 0, tds: num(v[`tds-${i.id}`]) || 0 }))
            .filter((p) => p.amount + p.tds > 0)
        })
        : await post(`/api/accounts/invoices/${inv.id}/receipts`, { ...v, amount: num(v.amount), tds: num(v.tds) || 0 });
      toast(`Payment recorded: ${saved.receiptNo}`);
      done();
    }
  });
}

function adjustAdvance(inv, done) {
  const most = Math.min(Number(inv.balance), Number(inv.advanceAvailable));
  modal({
    title: `Adjust advance on ${inv.invoiceNo}`, submit: 'Adjust',
    body: `<p class="sub">Advance ${rupees(inv.advanceAvailable)} · Balance ${rupees(inv.balance)}</p>
      ${field('amount', 'Amount to adjust (₹)', input('amount', most.toFixed(2), `type="number" min="0.01" max="${most.toFixed(2)}" step="0.01"`), { required: true })}`,
    onSubmit: async (v) => {
      await post(`/api/accounts/invoices/${inv.id}/advance`, { amount: num(v.amount) });
      toast('Advance adjusted');
      done();
    }
  });
}

function reverseAdvance(adjustment, done) {
  modal({
    title: `Reverse the advance of ${rupees(adjustment.amount)}`, submit: 'Reverse adjustment', danger: true,
    body: reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(`/api/accounts/advances/${adjustment.id}/reverse`, { reason });
      toast('Adjustment reversed');
      done();
    }
  });
}

function reverseReceipt(receipt, done) {
  modal({
    title: `Reverse ${receipt.receiptNo}`, submit: 'Reverse receipt', danger: true,
    body: `<p class="sub">${rupees(receipt.amount)}${Number(receipt.tds) ? ` + TDS ${rupees(receipt.tds)}` : ''} will no longer count as received${receipt.alsoOn ? `, nor its parts on ${esc(receipt.alsoOn)}` : ''}. This can't be undone.</p>` + reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(`/api/accounts/receipts/${receipt.id}/reverse`, { reason });
      toast(`${receipt.receiptNo} reversed`);
      done();
    }
  });
}

function cancelInvoice(inv, done) {
  modal({
    title: `Cancel ${inv.invoiceNo}`, submit: 'Cancel invoice', danger: true,
    body: '<p class="sub">The number stays used and the invoice stays in the books as cancelled. This can\'t be undone.</p>' + reasonField(500, 'Reason (at least 10 characters)'),
    onSubmit: async ({ reason }) => {
      requireReason(reason, 10);
      await post(`/api/accounts/invoices/${inv.id}/cancel`, { version: inv.version, reason });
      toast(`${inv.invoiceNo} cancelled`);
      done();
    }
  });
}

function deleteDraft(inv, done) {
  modal({
    title: 'Delete this draft?', submit: 'Delete draft', danger: true, body: '<p class="sub">A draft has no number, so nothing is lost from the books.</p>',
    onSubmit: async () => {
      await remove(`/api/accounts/invoices/${inv.id}?version=${inv.version}`);
      toast('Draft deleted');
      done();
    }
  });
}

/* ---------- Credit and debit notes ---------- */

const KIND = { CREDIT: 'Credit note', DEBIT: 'Debit note' };

/** Asks for the note's date, reason and taxable value, shows the tax as the invoice is taxed, and saves it. */
function noteDialog(inv, kind, done) {
  modal({
    title: `${KIND[kind]} for ${inv.invoiceNo}`, submit: `Save ${KIND[kind].toLowerCase()}`,
    body: `${field('noteDate', 'Date', input('noteDate', today(), `type="date" max="${today()}" min="${inv.invoiceDate}"`), { required: true })}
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
    emptyTitle: 'No credit or debit notes yet'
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
    emptyTitle: 'No quotations yet',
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
    emptyTitle: 'No expenses this month',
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
    emptyTitle: 'Nothing outstanding'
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
  // One white card around the year switch, the table and the pills, as on the Invoices tab.
  box.innerHTML = head + '<div class="acc-sw-list acc-gst-card">' +
    `<div class="filters acc-filters"><span class="toggle">${years.map((y) => `<a class="${y === r.financialYear ? 'on' : ''}" href="#accounts/gst?fy=${y}">FY 20${y}</a>`).join('')}</span>
      <span class="acc-action">${exportButton(r.financialYear)}</span></div>` +
    (r.months.length ? '<div class="acc-gst">' + table(['Month', 'Invoices', 'Taxable', 'CGST', 'SGST', 'IGST', 'Round off', 'Total'], [...r.months.map((m) => `<tr>
      <td>${MONTH[Number(m.month.slice(5)) - 1]} ${m.month.slice(0, 4)}</td><td>${esc(m.invoices)}</td><td class="num">${rupees(m.taxable)}</td><td class="num">${rupees(m.cgst)}</td>
      <td class="num">${rupees(m.sgst)}</td><td class="num">${rupees(m.igst)}</td><td class="num">${rupees(m.roundOff)}</td><td class="num">${rupees(m.total)}</td></tr>`),
    `<tr class="acc-sum"><td><b>Total</b></td><td><b>${esc(t.invoices)}</b></td><td class="num"><b>${rupees(t.taxable)}</b></td><td class="num"><b>${rupees(t.cgst)}</b></td>
      <td class="num"><b>${rupees(t.sgst)}</b></td><td class="num"><b>${rupees(t.igst)}</b></td><td class="num"><b>${rupees(t.roundOff)}</b></td><td class="num"><b>${rupees(t.total)}</b></td></tr>`]) + '</div>' +
      // The year's invoices, as under the Invoices list: Total, Paid (with TDS) and Pending.
      `<div class="acc-sw-sums"><span class="acc-pill">Total <b>${rupees(r.money.total)}</b></span>
        <span class="acc-pill green">Paid <b>${rupees(r.money.paid)}</b></span><span class="acc-pill amber">Pending <b>${rupees(r.money.pending)}</b></span></div>`
      : emptyState(`No GST in FY 20${r.financialYear}`)) + '</div>';
}
