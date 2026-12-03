# CRM modules: Client Dashboard, Equipment Register, Service

For developers of the other BECQ QA Manager modules. It says what exists, how to plug in, and what is still open.

The Service module is labelled **ULR** in the app (sidebar, page heading, form). Its route (`#service`), API (`/api/requests`)
and code keep the name Service. The sidebar lists Client Dashboard under Operations, above Equipment Register.

## Files

| Where | What |
|---|---|
| `backend/.../db/migration/V3…V7` | Tables, constraints, indexes; V6: unique ULR number, `public_base_url` setting; V7: `client_activity` (calls, meetings, notes, follow-ups) |
| `backend/.../crm/common` | Errors, roles (`Access`), audit, number series, settings, India date (`Today`), search, summary, PIN lookup |
| `backend/.../crm/client`, `equipment`, `service` | Controller → service → `JdbcClient` |
| `frontend/js/core.js`, `domain.js`, `palette.js`, `qr.js` | Shared helpers, wording of clients/machines/requests, Ctrl+K search, QR codes |
| `frontend/js/views/datatable.js` | The list tables' Export menu, resizable columns, row pen and editing a cell in place |
| `frontend/js/views/` | `clients.js`, `equipment.js`, `service.js`, `shared.js`; `studio.js` (full-page forms), `scan.js` (what a QR opens) |
| `frontend/js/cells.js`, `scanurl.js` | Pasted cells / CSV reader and QR link builder; no `document`, so `frontend/test/*.test.js` tests them with Node |
| `frontend/js/vendor/qrcode.js` | qrcode-generator 2.0.4, MIT, Kazuhiko Arase |
| `frontend/css/crm.css` | Styles, phone cards, print layouts |
| `frontend/e2e/crm-flow.js` | Browser test of the main flow |
| `docs/crm-dev-seed.sql` | Development sample data, never for production |

The shell files `frontend/js/app.js` and `frontend/index.html` were changed for routing, the search button and `crm.css`.

## Features

The PRD itself is not in this repository, so features are mapped to the PRD series, not to single IDs.

| PRD | Built | Not built |
|---|---|---|
| CL-01…09 | List, filters, export, form with GSTIN/PIN/duplicate help, client page with timeline, NABH countdown and bundling, inactive/reactivate | Editing of `client_site` and `client_document` (tables exist; no endpoint was specified). Reports issued and Outstanding show "Coming soon" on the client page |
| EQ-01…09 | Register, due tracking, bundles, import, QR stickers, tube history, decommission/recommission | Choosing a site on the form (the API accepts `siteId`) |
| SV-01…04 | List, board, new/bulk request, request page, notes, activity, job card, cancel, not tested | – |

## API

All under `/api`, all need a session. Errors are `{"error", "field"?}`.

| Endpoint | Change role |
|---|---|
| `GET /clients` (`q type city active health page`), `/clients/{id}`, `/clients/similar`, `/clients/{id}/timeline` | read |
| `GET /clients/export.csv` | ADMIN, ACCOUNTS |
| `POST /clients`, `PUT /clients/{id}`, `POST /clients/{id}/deactivate`, `/reactivate` | ADMIN, ACCOUNTS |
| `POST /clients/import` (`rows`, `dryRun`: each row through the form's own checks, one transaction per row) | ADMIN, ACCOUNTS |
| `POST /clients/{id}/delete` (`confirm`: the exact name; 409 when the client has machines or requests) | ADMIN, ACCOUNTS |
| `POST /clients/{id}/activities` (`kind date body equipmentId planned`), `…/activities/{activityId}/done` | ADMIN, ACCOUNTS, ENGINEER |
| `GET /equipment` (`clientId modality status q page`), `/equipment/cards` (`modality status q page`: hospitals with their matching `machines`), `/equipment/due` (`bucket modality month day page`), `/due-months` (`modality`), `/due-days` (`modality`), `/bundles` (`days clientId`), `/{id}`, `/{id}/history` | read |
| `POST /equipment`, `PUT /equipment/{id}`, `POST …/decommission`, `…/recommission`, `/equipment/import` | ADMIN, ENGINEER |
| `POST /equipment/{id}/delete` (`confirm`: the exact serial number; 409 when it has requests or history) | ADMIN, ENGINEER |
| `GET /requests` (`status clientId from to q page board`), `/requests/{id}`, `…/notes`, `…/activity` | read |
| `POST /requests`, `/requests/bulk`, `…/cancel` | ADMIN, ACCOUNTS |
| `POST …/items/{itemId}/not-tested`, `…/notes` | ADMIN, ACCOUNTS, ENGINEER |
| `GET /search?q=`, `/crm/summary`, `/crm/settings`, `/pincodes/{pin}` | read |

Additions to the original contract: `GET /crm/settings` (QA frequency and due-soon days for the forms, `publicBaseUrl` for QR codes, null when not set), `health` on clients, `month` on due, `clientId` on bundles. Lists take `page` and answer
50 rows with `total`, `page` and `pageSize`, or `size` rows (5 to 100) when the request names one; clients are always
paged, and the other lists without `page` return at most 500 rows. The pages show 10 rows (cards 12) under a pager
with page numbers, Previous / Next and **Rows per page** (10 / 25 / 50; cards 12 / 24 / 48), which the browser
remembers. Export still fetches every row.
`board=true` returns open requests and those completed in the last 30 days. `/pincodes/{pin}` returns `{"items": []}` because one PIN has several
offices.

## Hooks for other modules

Call the Java methods in your own transaction. Never update our tables directly. The hooks do not check roles: **your module must check who may
schedule or authorise** before calling.

| Team | Contract |
|---|---|
| QA & Reports | **Use** `QaReportHook.recordQaReport(requestId, equipmentId, ulrNo, reportDate, testDate, "PASS"/"FAIL", user)`: it issues the report and moves the due date in one transaction, so a refused ULR number saves neither. It also keeps the test date, result and recalibration date on the request item (`test_date`, `qa_result`, `next_due_date`, V21), which the ULR register shows; a report issued through `markItemReportIssued` alone has no QA test date there. A ULR number can be used once (409). The separate hooks remain: `EquipmentService.applyQaResult(equipmentId, testDate, "PASS"/"FAIL", user)`; `ServiceRequestService.markItemInProgress(requestId, equipmentId, user)`; `markItemReportIssued(requestId, equipmentId, ulrNo, reportDate, user)`. These act on the machine's QA test; pass a `serviceType` after `equipmentId` for a survey or other service. An older test date never pulls the due date back. Own the route `#qa-reports/new?equipment={id}&modality={code}` by adding `qa-reports` to `PAGES` in `app.js` and removing it from `PENDING`. The Start QA buttons appear by themselves once that page exists; until then `#qa-reports` is a Coming soon page |
| Scheduler | `markScheduled(requestId, visitDate, engineerName, user)`, `markRescheduled(requestId, visitDate, engineerName, user)` (keeps it SCHEDULED, logs RESCHEDULE) and `markUnscheduled(requestId, user)`. Read `GET /requests?status=NEW`. A visit booked without an engineer is not on the request yet: the ULR request page reads it from `GET /api/scheduler/requests/{id}/visit` ("To be assigned") and the hospital timeline reads the Scheduler's `visit` table (never writes it) |
| Staff Management | None. We show the engineer name the Scheduler sets |
| Accounts | Implement `crm.client.OutstandingProvider` as a bean; the Outstanding card then shows it. Only ADMIN receives `outstanding` in `GET /clients/{id}` (`Access.MONEY_READ`); every other role, ACCOUNTS too, gets no such key and no card. Read client `stateCode` and `gstin`, `app_setting.company_state_code`, and `GET /requests?status=COMPLETED` |
| Client Feedback | Read `GET /requests?status=COMPLETED` |
| Compliance | Read `GET /equipment` (`aerbStatus`, `licenceRegNo`, `dueStatus`) and `GET /clients/{id}` (RSO, NABH) |
| Password Management | Read `aerbEquipmentId`, `licenceRegNo`, `eloraInstituteId`. We store no passwords |
| Dashboard | `GET /crm/summary`, `GET /equipment/due` |
| Settings | Owns `app_setting` and `number_series`; we only read them. A change takes effect on the next request. A number setting that is not a positive whole number is logged and its default used. `public_base_url` (e.g. `https://qa.example.com`) is the address QR codes link to; empty means the address the page was opened from |

## Run and test

1. Follow "Run it locally" in the README, including the seed step.
2. Backend tests need a PostgreSQL database whose name ends in `_test`. **It is wiped on every run.** Create it once with
   `docker compose exec db createdb -U becq becq_test`, set `TEST_DB_PASSWORD` (or `DB_PASSWORD`), then run `./mvnw test`.
3. Frontend unit tests: `node --test "frontend/test/*.test.js"` and `node --test frontend/e2e/skyline.test.js` (Node 22 or later).
4. Browser test: see the comment at the top of `frontend/e2e/crm-flow.js`. It needs a freshly seeded database.

`V5` creates `pg_trgm`. The database user must own the database or have CREATE on it.

## Due Skyline

`#equipment-register/due` opens with a year of QA due dates as a heat map that folds up into a 3D skyline.

- **Data:** `GET /api/equipment/due-days?modality=` answers `{ "today", "days": [{ "date", "count", "clients": "A|B" }], "overdue", "noQa" }` for today
  and the next 364 days. Days with nothing due are left out. Like every due list it uses the Indian date and leaves out inactive clients, so a
  building always counts the same machines that a click on it lists (`GET /api/equipment/due?day=YYYY-MM-DD`).
- **Widget:** `frontend/js/widgets/skyline.js`, plain JavaScript on one canvas, no dependencies. `mountSkyline(host, options)` returns
  `{ root, update(options), destroy() }`; `update` keeps the view and angle. `buildGrid` and `dayMs` are pure and tested without a browser:
  `node --test frontend/e2e/skyline.test.js`. A widget removes itself once its page has been replaced.
- **CSP rule:** production sends `style-src 'self'` without `unsafe-inline`, development does not. Never write `style="…"` into HTML: it works in
  development and is ignored in production. Set styles through `el.style`, or use a class or an SVG attribute.
## Behaviour worth knowing

- **Hospital timeline.** The client page shows a strip under the details: a red TODAY line, an icon on each day, and a blue
  bar while a request is open (dark blue while still open). Hovering or focusing an icon shows its details; clicking pins them.
  - Zoom: scroll on the strip (or pinch, or + / −) zooms around the pointer from 3 years down to 14 days; drag moves through
    time; double-click or Home goes back to six months; 3 / 6 / 12 months jump to those windows. Labels follow the zoom:
    months, then Mondays, then every day.
  - Icons less than about one icon apart share a stack; zooming in spreads them. Every position comes from the event's own
    date, so zooming never moves an icon to another day. A stack that still covers several days says so in its tooltip,
    and every line in it carries its own date.
  - Events (the day a client was added is not one; a new client's timeline is empty): machines added, request raised / completed / cancelled (with reason), visits (planned while the
    request is SCHEDULED; a passed planned visit shows as missed), reports issued, machines "Not tested" (with reason),
    calls, meetings and notes, planned follow-ups, each machine's next QA due date, and the NABH assessment.
  - A machine whose QA date has passed is listed under **Not done** with the latest reason written for it since it fell
    due (a note tied to that machine, or a "Not tested" reason), or "No reason recorded yet" and an **Add reason** button.
  - The strip draws `GET /clients/{id}/timeline` (`{today, items}`) and is redrawn after every log, reason or "Mark done".
- **Client page** (`#client-dashboard/{id}`): details, QR code and the timeline strip; it has no tabs. **+ Add machine** opens
  the Equipment Register's new machine form with this hospital already chosen; the hospital's machines are in the register.
  - "Schedule for later" in **+ Log activity** (there is no separate Schedule button) plans a call or meeting for today or a later day; a later
    date picked while "Already done" is chosen switches to scheduling. Something already done takes today or an earlier
    date. Scheduled items are listed under **Scheduled** below the strip (today's marked "Today") until **Mark done**;
    one whose day has passed moves to **Not done**.

- A client with the same name in the same city is refused, with or without a GSTIN; so is the same name with the same GSTIN.
  `docs/crm-duplicate-clients.sql` lists pairs saved before this rule.
- The Equipment Register opens as **cards**: one per hospital in client ID order, four in a row (three, two or one on
  narrower screens), wrapping onto new rows; no photos and no colours. Every card is a plain white rectangle of the same
  size (236 px high): a monogram in the button blue, the hospital's name, city and state and client ID, a small rounded chip for each
  matching machine (short name; its
  title gives the full name, serial number and next QA; it opens the machine) and **No. of machines**. Chips that do not
  fit are counted on a "+N" chip that opens the hospital's machines in the table; this is worked out again when the
  window changes size. Filters and search work as in the table. A card (or its "+N") opens the hospital **inside the
  register** (`#equipment-register/hospital/{id}`): its details (address, licensee, contact, contact email, registered
  mobile no., registered email ID, eLORA ID, GSTIN) and its machines with their icons, ending in an **Actions** column (ADMIN, ENGINEER): "⋯" springs out Edit and
  Delete, as on the Client Dashboard. Delete needs the exact serial number typed; a machine that has been in a request,
  has a tube change or is named on the timeline is refused ("decommission it instead"), so no history is lost. A machine
  opens its page, whose hospital link leads back here. Hospital names in the register table and the due list open this
  view too; nothing in the register leads to the Client Dashboard. A table never ends in an empty column: the Start QA
  column shows only once the QA &amp; Reports module exists. **Cards | Table** switches view (`?view=table`); the
  table keeps the eLORA columns, editing in place and picking machines for QR stickers.
- The Equipment Register table follows the eLORA sheet: one row per machine, in client ID order, with its client ID,
  hospital's name, address (address, district, state, PIN in one column), licensee (the RSO name), registered mobile and
  mail in one Contact column and eLORA institute number, then the machine, serial number and next QA. `GET /equipment`
  returns these hospital fields on every row.
- **List tables** (Client Dashboard, Equipment Register, Service):
  - Lists keep their fixed order (clients by name, the register by client ID, open requests first); there is no Sort menu.
  - Column lines: the tables draw separate borders, so a hovered or ticked row's background never covers the lines.
  - **Export** menu (ADMIN, ACCOUNTS): CSV or JSON of every row that matches the filters, fetched page by page. The client
    CSV comes from the server (`/clients/export.csv`).
  - **Columns** can be dragged wider or narrower at a header's edge; the widths are kept in the browser; double-click the edge
    to go back. Rows arrive with a short staggered animation (none when the system asks for reduced motion).
  - **Client Dashboard Actions** (ADMIN, ACCOUNTS): an ordinary last column with a "⋯" per row. Pressing it spins the
    "⋯" away and three icons bloom in its place, inside the same cell, so the column beside it is never covered: Edit (the full form), Username and password (`#password-management?client={id}`, for
    the Password Management module) and Delete. Esc or a click elsewhere folds them back.
  - **Delete** works like deleting a GitHub repository: the button wakes up only when the client's exact name is typed.
    A client with machines or requests is never deleted (409, "mark it inactive instead"), so no history is lost; an
    empty one goes with its contacts, sites, documents and timeline notes, and the audit log keeps its name and code.
  - **Register table, edit in place:** hovering an editable cell shows a pen; it opens the field in the cell (Enter saves,
    Esc cancels). The save reads the record as saved now, changes only that field and sends it through the same PUT and
    checks as the full form, then reloads the list. A refused value keeps the editor open with the reason and changes
    nothing. Fields: hospital name, address (address, district, state, PIN), licensee, registered mobile and mail, eLORA
    number (client role), serial number (machine role). Service rows have no fields that can be changed directly.
  - There is no hover card on hospitals any more; their page has everything.
- Under the Client Dashboard title one line counts up active clients, units in service, overdue and due soon
  (`GET /crm/summary`). Each client has a blue monogram (grey when inactive); a row opens the client wherever it is
  clicked (not on its links or actions) and shows a blue bar on hover; Units is a pill; the eLORA ID has a copy
  button on hover; Valid upto says how long is left, or how long overdue in red. All nine columns fit a 1366 px screen.
- The Client Dashboard has no top tiles; its filters are search and type, then **Import** and Export. The list, without
  colours, shows active and inactive clients ("inactive" under the name): client name (type under it), address (city,
  state), licensee (`rsoName`), contact (the primary contact's name with mobile under it), email, Ins. eLORA ID, **Units**
  (machines not decommissioned), valid upto (the earliest next QA of its machines) and Actions. `GET /clients` returns
  `rsoName`, `contactName`, `contactPhone`, `contactEmail`. `GET /crm/summary` stays for the Dashboard module.
- **Client import** (`#client-dashboard/import`): paste cells from Excel or choose a CSV, **Check** (nothing saved), then
  **Import** the ready rows. The eLORA sheet's headings are understood (Hospital name, Licensee, Ins. eLORA No., Contact
  person, Con. per. Mobile No., …); Name, City and State are needed; GSTIN, PIN and duplicate names are checked as on the form.
- The new / edit forms fill the page beside the sidebar, so the sidebar stays in sight (on a phone it is a drawer).
- The client form asks for the client's **Registered mobile no.** and **Registered email ID** (the `phone` and `email`
  fields, optional so older clients and imports still save). They show on the client's page, the register's hospital
  view and the client QR page, never in the Client Dashboard table, whose Contact and Email columns are the primary
  contact's.
- **QA health** (the badge on the client page) sums up a client's machines that are not decommissioned:
  *Overdue* (any machine past its QA date), *Needs attention* (any due within 60 days or with no QA on record), *All
  valid*, *No machines*.
- Hospitals, serial numbers, phones (`tel:`) and mails (`mailto:`) in these tables are links.
- The **ULR list is BECQ's ULR register**: one row per machine on a request (`GET /requests/items`, same filters as
  `GET /requests`, which is unchanged for other modules and the Board). Columns: SRF no. (the request number), request
  date, institute name, address (city, state), ULR no., QA report (Done with the report date under it, or Pending / In
  progress / Not tested), equipment (modality, make / model, serial), QA test done date, **recalibration date**, days left
  and reminder. Recalibration date is the next QA date: for a machine's newest issued QA report it is the machine's own
  `next_due_date`, so it always matches the Equipment Register; a report the machine has been re-tested since keeps the
  date it set ("Re-tested since"). Reminder: Overdue, Due soon (within the `due_soon_days` setting), Valid, QA failed,
  Report pending, Not tested, Cancelled, Decommissioned. Search also finds a ULR or serial number. Export gives the same
  columns. Report dates come from the QA & Reports module through `QaReportHook`.
- Choosing "Not accredited" clears the NABH number and dates. Contacts keep their ids when a client is edited.
- A machine's installation date can't be after its last QA date. Machines under repair are not bundled or ticked for you on a new request,
  but can be ticked by hand.
- Only ADMIN and ACCOUNTS can export the client CSV. Phone numbers such as `+91 98430 12345` export without the apostrophe that guards
  against formulas.
- A full-page form that has been typed in asks before it is left, and the browser asks before the tab is closed. A dialog keeps Tab inside
  itself, and a click beside it does not close it once something is typed.
- Decommissioning a machine marks its unfinished items "Not tested" with the reason "Machine decommissioned: …"
  (`ServiceRequestService.closeItemsOfDecommissionedMachine`, called inside the decommission). A client with open requests
  can't be made inactive; the refusal names them (BECQ to confirm, D2).
- A request with an issued report can't be cancelled; mark its other machines "Not tested" instead (BECQ to confirm, D3).

- A QR code holds a link (`#equipment-register/{id}/scan` or `#client-dashboard/{id}/scan`), not the details. A sticker printed once always
  opens the latest saved details. The person scanning must be signed in. The link starts with `public_base_url`; while that is empty it uses the
  address the page was opened from, and the QR panel warns when that is an IP address, localhost or plain http (BECQ to confirm, D5). Older
  `#equipment-register/{id}` links still work.
- "Today" is the date in India, whatever the server's time zone.
- A request is stuck after 7 days in NEW, when its visit date has passed while SCHEDULED, or after 14 days IN_PROGRESS with no change.
- Machines of inactive clients leave the due lists and the summary.
- A machine can't be moved to another client. A decommissioned machine must be put back in service before editing.
- When every machine of a request is done, it is COMPLETED if at least one report was issued. If every machine is "Not tested"
  it closes as CANCELLED with the reason "All machines not tested: " and the reasons (BECQ to confirm, D1).
- A machine is held by an open request only while its item is still to be done. Once it is "Not tested" or its report is
  issued, it can go into a new request.

## Open decisions for BECQ

| Question | Until answered |
|---|---|
| Does a failed QA move the next due date? | No (one line in `applyQaResult`) |
| Does the request counter restart each year? | No; the number carries the year (D4) |
| Where do QR stickers point? | `public_base_url`, else the address the page was opened from (D5) |
| Should a request whose machines are all "Not tested" close as cancelled? | Yes (D1) |
| Decommissioning closes the machine's open items; a client with open requests can't be made inactive? | Yes (D2) |
| May a request with an issued report be cancelled? | No (D3) |
| May ACCOUNTS create requests? | Yes |
| May ENGINEER mark "Not tested" and add notes? | Yes |
| Should machines of inactive clients stay in the due lists? | No |
| May a machine move between clients? | No |

## Verified and not verified

Verified on 1 Dec 2026, after the bug-fix batches, PostgreSQL 18.1, Java 21, Node 24, Windows 11:

- `mvnw test`: 189 tests, 0 failures. `node --test "frontend/test/*.test.js"`: 8 of 8; `skyline.test.js`: 6 of 6.
- `crm-flow.js` on a freshly seeded database: 118 of 118 checks passed, console clean. The 12 new checks (hover after an edit, no
  Start QA, dialogs, ticks, unsaved forms, export button per role, due tabs per modality) were first run against the code before the
  fixes: the 10 for frontend-only fixes failed there, as they should.

Verified on 30 Nov 2026, before the bug-fix batches:

- `mvnw test`: 117 tests, 0 failures, including concurrent saves, sign-in over HTTP, hostile input, and `ModuleContractTest`, which uses the hooks
  the way each other module will.
- Bad rows inserted by hand were refused by the constraints.
- `crm-flow.js`: 106 checks on a fresh database: 105 passed; the skyline reset check waited too short in a browser drawing one frame a second. Its wait was lengthened and the reset passed 3 of 3 on its own. Covers the flow, buttons per role, hover cards, exact dates on the due skyline,
  scan views, full-page forms, and 22 routes at 390 px without sideways scrolling.
- Text contrast on 13 pages was scanned against WCAG AA; the four spots found below 4.5:1 were darkened, not rescanned.
- Production build served with the production CSP: pages load without CSP errors.
- With 5,000 extra clients and 20,000 machines and reports, the slowest list took 0.6 s.
- Stickers measure 50 × 30 mm, 3 per row, in print layout. A generated QR code was decoded by a separate library.

Not verified: scanning a printed sticker with a phone, printing on paper, Firefox and Safari, `docker compose`, Nginx, and deployment.
The India Post PIN list is not loaded. Before a user signs in, the browser logs the 401 of `/api/auth/me`; that is existing behaviour.
