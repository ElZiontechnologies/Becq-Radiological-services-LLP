# BECQ QA Manager Project Analysis

Baseline as of 3 December 2026 on `feature/xavier` at `0698e6c`. The application has five implemented modules covering client records, equipment, service requests, visit scheduling, and accounts. Staff assignment and QA report generation are the main remaining links in the workflow from booking a visit to billing it.

## Architecture

The frontend uses plain JavaScript, HTML, and CSS. Vite serves it locally and Nginx serves it in production. Both proxy same-origin `/api` calls to a Java 21 Spring Boot backend. Spring Security handles sign-in and CSRF protection. PostgreSQL stores sessions and business records, and Flyway migrations `V1` through `V11` define the schema.

Start with the [README](../README.md) for local setup and production configuration, [app.js](../frontend/js/app.js) for page routing, and the [backend packages](../backend/src/main/java/com/becq/qamanager) for controllers and services.

## Implemented modules

| Module | Current capabilities |
| --- | --- |
| Client Dashboard | Client and contact records, GSTIN and PIN lookup, activity timeline, follow-ups, QR links, and the outstanding balance card |
| Equipment Register | Machine records, QA due tracking, due-date skyline, CSV and paste import, QR stickers, tube history, and decommissioning |
| Service | Individual and bulk requests, list and board views, notes, activity, job cards, cancellation, and machine-level Not tested status |
| Scheduler | Visit booking, rescheduling, cancellation, calendar, scheduling history, and the renewal list |
| Accounts | Quotations, GST invoices, receipts and TDS, outstanding balances, credit and debit notes, expenses, GST summaries, and Excel export |

The [CRM](CRM_MODULES.md), [Scheduler](SCHEDULER.md), and [Accounts](ACCOUNTS.md) docs cover the module APIs, permissions, and integration contracts.

## Integration work

- **Staff assignment.** Booking a visit leaves the Service request in `NEW`. Assigning an engineer through the existing API moves the request to `SCHEDULED`. The Scheduler links to a placeholder Staff Management screen. Engineer task creation and certificate checks require a `StaffGateway` implementation. History reminder buttons currently display a message instead of sending WhatsApp or email. [Scheduler contract](SCHEDULER.md) · [Scheduler UI](../frontend/js/views/scheduler.js)
- **QA Reports and billing.** `QaReportHook.recordQaReport` records an issued report and applies the QA result to the equipment in the same transaction. The QA & Reports page is pending. Accounts can prefill invoice lines from the issued reports on a completed request. [QA report hook](../backend/src/main/java/com/becq/qamanager/crm/service/QaReportHook.java) · [Invoice service](../backend/src/main/java/com/becq/qamanager/accounts/InvoiceService.java)
- **Client Accounts and Settings.** The Outstanding card already reads the Accounts balance for authorized roles, superseding the older status in the CRM docs. The client Invoices tab is still a placeholder and can use the existing invoice list API with `clientId`. The Accounts company profile has a read and update API. The Settings screen that would edit it is pending. [Client UI](../frontend/js/views/clients.js) · [Accounts API](ACCOUNTS.md#api)
- **Deployment.** The Lightsail workflow deploys on pushes to `main` and uses a frontend directory that differs from the root in the checked-in Nginx example. The live Nginx root needs verification before relying on the example for deployment. [Deployment workflow](../.github/workflows/deploy.yml) · [Nginx example](../frontend/nginx.conf)

## Verification and PRD

The production frontend build passed. All 25 frontend tests and 96 backend unit tests passed. PostgreSQL integration tests and the full browser flow were outside this verification run.

The original PRD is unavailable in this checkout. The module docs contain PRD references, and a requirement-by-requirement comparison depends on access to the original PRD. [CRM feature mapping](CRM_MODULES.md#features)
