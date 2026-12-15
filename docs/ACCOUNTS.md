# Accounts module

For developers of the other BECQ QA Manager modules: what Accounts does and how to read its data.

## Layout

One **Accounts** page: the title, "Quotations, GST invoices, receipts and outstanding.", and the tabs **Invoices** (count),
**Quotations** (count), **Receipts**, **Outstanding** (count of invoices with money owed), **Credit / debit notes**, **Expenses**,
**GST summary**. Each list has a search box with "x of y"; an empty list shows a ₹ mark, what belongs there and its add button.
Accounts has no Business details tab. BECQ's own details (name, address, phone, email, GSTIN, PAN, bank) are entered in
**Settings**, which saves them with `PUT /api/accounts/profile`; Accounts reads them with `GET /api/accounts/profile` for
invoices, quotations and notes.

## What is built

| PRD | Built |
|---|---|
| AC-03, AC-04 | GST invoices on a Swipe-style form: client, a completed request to bill (one item per machine with a report; the office enters the prices) or a manual invoice, dates, reference, items with quantity and discount, notes and terms, live totals. **Save as Draft** (no number), **Save**, **Save & Print**. **GST %** is typed on each invoice or quotation (0–28, default the company's 18%); CGST + SGST or IGST is not chosen on the form: the first two digits of the client's GSTIN (its state) decide it. Same state as BECQ: half CGST + half SGST; other state: IGST. The GSTIN's state is also the Place of Supply. Notes use their invoice's rate |
| AC-05 | Printed in BECQ's Swipe invoice layout: logo and TAX INVOICE, company name and GSTIN; **From** (BECQ: name, GSTIN, address, phone, email) and **Bill To** (client: name, GSTIN, phone, email, address) beside Invoice #, Invoice Date, Due Date, Place of Supply (33-TAMIL NADU), SAC and GST Rate; items under a blue header (#, Item, HSN/SAC, Amount); Taxable Amount, CGST, SGST and IGST with their rates, Total; items and quantity; amount in words ("INR … Rupees Only."); Amount Payable; bank account details; notes, terms; For BECQ / Authorized Signatory. Quotations and credit and debit notes use the same layout. The logo is `frontend/public/images/logo.png` |
| AC-06, AC-19 | Receipts numbered RCT/26-27/0001 (per financial year of the receipt date): amount, TDS, mode (UPI, bank transfer, cheque, cash), UTR or cheque number. Can be recorded while saving the invoice |
| AC-07 | Outstanding per client with ageing 0-30, 31-60, 61-90, over 90 days (from the invoice date) and overdue (past the due date) |
| AC-10 | Monthly GST summary per financial year: taxable, CGST, SGST, IGST, round-off, total; credit notes lower their month, debit notes raise it |
| AC-02 | Quotations on the same form (validity date instead of due date), numbered QT/26-27/0001: Draft → Sent → Accepted or Rejected; an accepted one becomes a draft invoice with **Convert to invoice**. Printed as a QUOTATION; past its validity it shows "Expired" |
| AC-08 | Credit and debit notes against an issued invoice, from the invoice page: date, reason, taxable value; taxed like the invoice; numbered CN/26-27/0001 and DN/26-27/0001; printable; cancelled with a reason |
| AC-09 | Expenses: travel, calibration, consumables, other; paid to, mode, bill or UTR number, optional service request; month view with totals per category; editable and deletable (audited) |
| AC-11 | **Export to Excel** (Invoices list and GST Summary): one .xlsx per financial year with Invoices, Receipts, Credit & Debit Notes and Expenses sheets |

No rate card (AC-01): decided on 3 Dec 2026; prices are entered on each invoice.

## Rules

- A draft has no number. Issuing takes the next number of the invoice date's financial year (`INV/26-27/0001`), in the same
  transaction, so numbers have no gaps or repeats. Numbers restart every 1 April.
- An issued invoice is never edited or deleted, only cancelled with a reason; its number stays used. A draft can be deleted.
- An invoice without GST (INVA series) needs a reason of at least 10 characters to be issued; a draft may wait for it.
  The reason shows on the invoice page and in the Excel export, not on the printed invoice.
- A request is billed on one invoice at a time; cancelling that invoice frees the request. Only a COMPLETED request can be billed.
- The buyer's name, address, GSTIN and state are kept on the invoice as they were on the day it was saved.
- Balance = invoice total + issued debit notes − issued credit notes − receipts and TDS − advance adjusted onto it + advance
  moved from it (reversed receipts and adjustments don't count).
- A credit note can be up to the invoice's value after earlier notes (total + debit notes − credit notes), paid or not. Past
  the balance (a credit note after payment) the invoice goes below zero: that is the client's **advance**, shown on the
  invoice as "Advance with client". It is never paid back here; it is adjusted onto another issued invoice of the same client
  with **Adjust advance** (up to that invoice's balance and the client's advance, taken from the oldest invoice in credit
  first). An adjustment is reversed with a reason, never deleted. While an invoice's advance is adjusted on another invoice, the receipt or credit note
  it came from can't be reversed or cancelled; the adjustment is reversed first. Outstanding, the client's balance and the Pending total
  count money owed only, so an invoice in credit doesn't lower them until its advance is adjusted.
- A receipt is never deleted. One recorded by mistake is reversed with a reason (at least 10 characters): it keeps its number
  and stays listed as Reversed, but no longer counts in the balance, outstanding, dashboard collections or the export's
  totals. Its UTR can then be recorded again. A reversal can't be undone.
- A debit note whose money is already received can't be cancelled. An invoice with
  issued notes can't be cancelled until the notes are, nor one with money received until its receipts are reversed, nor one an advance is adjusted to or from until
  that adjustment is reversed.
- A quotation can be changed while Draft or Sent; once Accepted or Rejected it can't. One accepted quotation makes one invoice
  (again only if that invoice is cancelled).
- Each receipt takes the next number of its date's financial year (`RCT/26-27/0001`) when it is saved; a refused one
  takes none. Receipts saved before V47 were numbered in date order.
- A UTR or transaction number is recorded on one receipt only, across all invoices and modes; a cheque number once per
  client. Case and spaces are ignored; cash receipts are not checked.
- One receipt can be spread over several issued invoices of the same client (FR-AC-04): it takes one number and each
  invoice gets its own row under it, with its part of the amount and TDS. Reversing it from any of those invoices reverses
  every part.
- Amount + TDS of a receipt (or of each part) can't be more than the balance. Totals are rounded to the nearest rupee; taxes are kept to the paisa.
- The server works out every figure; the form's live totals (`frontend/js/money.js`) are only a preview of the same sums.

## Tables (migration `V10__accounts.sql`)

`accounts_profile` (BECQ's details, one row; moves to Settings later), `accounts_number`, `quotation`, `quotation_line`,
`invoice_note`, `expense` (V11), (numbers per financial
year), `invoice`, `invoice_line`, `receipt`. Accounts reads `app_setting.company_state_code` (owned by Settings) and clients,
machines and requests (owned by the CRM); it never writes them.

## API

All under `/api/accounts`, all need a session. Errors are `{"error", "field"?}`. Read: ADMIN, ACCOUNTS (and TECHNICAL_MANAGER
once that role exists). Change: ADMIN, ACCOUNTS. Engineers and viewers get 403.

| Endpoint | What |
|---|---|
| `GET /profile`, `PUT /profile` | BECQ's invoice details, with `companyStateCode` and `canManage`; edited from Settings |
| `GET /counts` | `{invoices, quotations, outstanding}` for the tabs |
| `GET /receipts` | Every receipt with its invoice, newest first (Receipts tab) |
| `GET /invoices?status&clientId&q` | Invoices with `total`, `settled`, `credits`, `debits`, `balance`, `paymentStatus` (DRAFT, UNPAID, PART_PAID, PAID, OVERDUE, CANCELLED) |
| `GET /invoices/{id}` | One invoice with lines, receipts, `adjustments` (its notes) and the company details for printing |
| `GET /billable?clientId` | Completed requests of a client not billed yet |
| `GET /from-request/{requestId}` | Invoice items for a request, one per machine with a report, without prices (not saved) |
| `POST /invoices`, `PUT /invoices/{id}` | Save: `{clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment}` |
| `DELETE /invoices/{id}?version` | Delete a draft |
| `POST /invoices/{id}/cancel` | `{version, reason}` |
| `POST /invoices/{id}/receipts` | `{receiptDate, amount, tds, mode, reference, notes}` → `{id, receiptNo, invoiceId}` |
| `POST /invoices/{id}/advance` | `{amount}`: adjust the client's advance onto this invoice. Invoices carry `advance`, `advanceAvailable`, `advanceIn`, `advances`, `canAdjustAdvance` |
| `POST /advances/{id}/reverse` | `{reason}` |
| `POST /receipts` | One receipt over several invoices: `{receiptDate, mode, reference, notes, parts: [{invoiceId, amount, tds}]}` → `{id, receiptNo}`; a part's errors name `amount-{invoiceId}` / `tds-{invoiceId}` |
| `POST /receipts/{id}/reverse` | `{reason}`, for every part of the receipt; receipts carry `reversedAt`, `reverseReason`, `reversedBy` |
| `GET /quotations?status&q`, `GET /quotations/{id}` | Quotations (`expired`, `next` statuses, `canConvert`) |
| `POST /quotations`, `PUT /quotations/{id}` | `{clientId, quoteDate, validUntil, reference, notes, terms, lines, version}` |
| `POST /quotations/{id}/status` | `{status: SENT/ACCEPTED/REJECTED, version}` |
| `POST /quotations/{id}/convert` | `{version}` → `{invoiceId}` of the new draft invoice |
| `GET /notes?kind`, `GET /notes/{id}` | Credit and debit notes |
| `POST /invoices/{id}/notes` | `{kind: CREDIT/DEBIT, noteDate, reason, taxable}` |
| `POST /notes/{id}/cancel` | `{reason}` |
| `GET /expenses?month&category` | A month's expenses with `byCategory` and `total` |
| `POST /expenses`, `PUT /expenses/{id}`, `DELETE /expenses/{id}` | `{expenseDate, category, description, amount, paidTo, mode, reference, requestId}` |
| `GET /export.xlsx?fy=26-27` | The auditor's workbook (ADMIN, ACCOUNTS) |
| `GET /outstanding` | Per client balance and ageing, with totals |
| `GET /gst-summary?fy=26-27` | Months and totals of a financial year |

## For other modules

- **Client Dashboard:** Accounts implements `crm.client.OutstandingProvider`, so the client page's Outstanding card shows the
  client's balance (issued invoices less receipts and TDS).
- **Dashboard:** the "outstanding amount" card can read `GET /api/accounts/outstanding` → `totals.balance`.
- **Client Feedback, Compliance:** read invoices with `GET /api/accounts/invoices?clientId=`.
