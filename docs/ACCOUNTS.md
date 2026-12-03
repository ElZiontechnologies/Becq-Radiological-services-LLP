# Accounts module

For developers of the other BECQ QA Manager modules: what Accounts does and how to read its data.

## What is built (phase 1, PRD "Must")

| PRD | Built |
|---|---|
| AC-03, AC-04 | GST invoices on a Swipe-style form: client, a completed request to bill (one item per machine with a report; the office enters the prices) or a manual invoice, dates, reference, items with quantity and discount, notes and terms, live totals. **Save as Draft** (no number), **Save**, **Save & Print**. Same state as BECQ: CGST + SGST; other state: IGST, at the rate in Company Details |
| AC-05 | A4 tax invoice: BECQ letterhead, GSTIN, PAN, bill-to and place of supply, items with SAC, taxes, round-off, amount in words, bank details, signatory. "DRAFT" / "CANCELLED" across the page when it applies |
| AC-06 | Receipts: amount, TDS, mode (UPI, bank transfer, cheque, cash), UTR or cheque number. Can be recorded while saving the invoice |
| AC-07 | Outstanding per client with ageing 0-30, 31-60, 61-90, over 90 days (from the invoice date) and overdue (past the due date) |
| AC-10 | Monthly GST summary per financial year: taxable, CGST, SGST, IGST, round-off, total |

No rate card (AC-01): decided on 3 Dec 2026; prices are entered on each invoice.

Not yet (phase 2): quotations (AC-02), credit and debit notes (AC-08), expenses (AC-09), Excel export (AC-11).

## Rules

- A draft has no number. Issuing takes the next number of the invoice date's financial year (`INV/26-27/0001`), in the same
  transaction, so numbers have no gaps or repeats. Numbers restart every 1 April.
- An issued invoice is never edited or deleted, only cancelled with a reason; its number stays used. A draft can be deleted.
- A request is billed on one invoice at a time; cancelling that invoice frees the request. Only a COMPLETED request can be billed.
- The buyer's name, address, GSTIN and state are kept on the invoice as they were on the day it was saved.
- Amount + TDS of a receipt can't be more than the balance. Totals are rounded to the nearest rupee; taxes are kept to the paisa.
- The server works out every figure; the form's live totals (`frontend/js/money.js`) are only a preview of the same sums.

## Tables (migration `V10__accounts.sql`)

`accounts_profile` (BECQ's details, one row; moves to Settings later), `accounts_number` (numbers per financial
year), `invoice`, `invoice_line`, `receipt`. Accounts reads `app_setting.company_state_code` (owned by Settings) and clients,
machines and requests (owned by the CRM); it never writes them.

## API

All under `/api/accounts`, all need a session. Errors are `{"error", "field"?}`. Read: ADMIN, ACCOUNTS (and TECHNICAL_MANAGER
once that role exists). Change: ADMIN, ACCOUNTS. Engineers and viewers get 403.

| Endpoint | What |
|---|---|
| `GET /profile`, `PUT /profile` | BECQ's invoice details, with `companyStateCode` and `canManage` |
| `GET /invoices?status&clientId&q` | Invoices with `total`, `settled`, `balance`, `paymentStatus` (DRAFT, UNPAID, PART_PAID, PAID, OVERDUE, CANCELLED) |
| `GET /invoices/{id}` | One invoice with lines, receipts and the company details for printing |
| `GET /billable?clientId` | Completed requests of a client not billed yet |
| `GET /from-request/{requestId}` | Invoice items for a request, one per machine with a report, without prices (not saved) |
| `POST /invoices`, `PUT /invoices/{id}` | Save: `{clientId, requestId, invoiceDate, dueDate, reference, notes, terms, lines, issue, version, payment}` |
| `DELETE /invoices/{id}?version` | Delete a draft |
| `POST /invoices/{id}/cancel` | `{version, reason}` |
| `POST /invoices/{id}/receipts` | `{receiptDate, amount, tds, mode, reference, notes}` |
| `GET /outstanding` | Per client balance and ageing, with totals |
| `GET /gst-summary?fy=26-27` | Months and totals of a financial year |

## For other modules

- **Client Dashboard:** Accounts implements `crm.client.OutstandingProvider`, so the client page's Outstanding card shows the
  client's balance (issued invoices less receipts and TDS).
- **Dashboard:** the "outstanding amount" card can read `GET /api/accounts/outstanding` → `totals.balance`.
- **Client Feedback, Compliance:** read invoices with `GET /api/accounts/invoices?clientId=`.
