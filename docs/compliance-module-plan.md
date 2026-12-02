# Compliance Module (Module 10): Implementation Plan

Owner: sasidharan-G-R · Branch: `feature/sasiT1` · Order: **AERB → NABL → NABH → Instruments & Calibration**

## 1. Context
BECQ calibrates hospital X-ray, CT and C-Arm machines and issues QA reports. Compliance tracks BECQ's regulatory standing (AERB, NABL), client hospital readiness (NABH) and the test instruments used to do QA. Our scope is **Module 10 only**. The password vault and the other modules are out of scope.

## 2. Team stack: follow these patterns exactly
| Layer | Team choice | Our pattern |
|---|---|---|
| Backend | Java 21, Spring Boot 4.2 | package `com.becq.qamanager.compliance.<part>` |
| DB access | `JdbcClient` (no JPA/Hibernate) | same as `auth/AuthAuditService.java` |
| DTOs | Java `record`s + `jakarta.validation` | same as `auth/LoginRequest.java` |
| Schema | Flyway SQL | `backend/src/main/resources/db/migration/V20__...` and up (CRM owns V3–V19) |
| Files | S3 bucket (AWS SDK v2) | shared `FileStorageService`; the CRM module will reuse it |
| Security | Session + CSRF (`SecurityConfig`) | `/api/compliance/**` is already authenticated. Add `@PreAuthorize` for each role |
| Roles | `ADMIN, ENGINEER, ACCOUNTS, VIEWER` (V1 constraint) | see section 8 |
| Frontend | Plain JS, single `frontend/js/app.js`, hash routes | `#compliance` route exists, currently renders a placeholder |
| Tests | JUnit (`backend/src/test/...`) | one test class per service |

## 3. Folder structure we will add
```
backend/src/main/java/com/becq/qamanager/compliance/
  common/        ComplianceAudit.java, DueDates.java, ApiErrors.java
  files/         FileStorageService (S3), FileController (/api/files/{id})
  aerb/          AerbController, AerbService, records…
  nabl/          NablController, NablService, UlrSequenceService, records…
  nabh/          NabhController, NabhService, records…
  instruments/   InstrumentController, InstrumentService, records…
backend/src/main/resources/db/migration/
  V20__compliance_foundation.sql  V21__compliance_aerb.sql  V22__compliance_nabl.sql
  V23__compliance_nabh.sql        V24__compliance_instruments.sql
frontend/js/compliance/   (ES modules loaded from app.js)
  index.js  aerb.js  nabl.js  nabh.js  instruments.js  ui.js (table/form helpers)
frontend/css/compliance.css
```

## 4. Step 0: Foundation (before AERB)
- **Client, equipment and service requests come from the CRM module** (Sureyy, branch `ferature/sureyy`). We only read them: `client`, `equipment` (`aerb_equipment_id`, `aerb_status`, `licence_reg_no`, `last_qa_date`, `next_due_date`), and `service_request_item` (`ulr_no`, `report_date`). We never write to their tables. Requests for changes on their side are in [partner-change-requests.md](partner-change-requests.md).
- **QA records belong to QA & Reports.** Compliance doesn't create them.
- **V20 migration:**
  - `compliance_audit` (append-only: user_id, action, entity, entity_id, details jsonb, created_at)
  - `stored_file` (id, s3_key, original_name, content_type, size_bytes, sha256, owner_entity, uploaded_by, uploaded_at)
- **File service:**
  - PDF/JPG/PNG only, max 10 MB, type checked from the bytes.
  - Keys are random UUIDs.
  - The bucket and credentials come from `.env` (`S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`). Never commit them.
  - Downloads go through `GET /api/files/{id}` (session required).
- **Frontend:** `#compliance` opens a tabbed page (Home · AERB · NABL · NABH · Instruments). Wire it up in `render()` in `app.js`.
- **Rules:** no hard delete (`active=false`), every write goes to `compliance_audit`, and `DueDates.next(lastQa, months)` = last QA + months − 1 day.

## 5. b → AERB (CO-01 … CO-06): V21
| ID | Feature | Table / field | Key rule |
|---|---|---|---|
| CO-01 | BECQ AERB authorisation | `becq_authorisation` (type, number, valid_from, valid_until, doc_path) | Alert 60 days before expiry |
| CO-02 | Machine licence/registration status | `equipment.aerb_*` | Flag machines with no licence number or no AERB Equipment Id ("Id missing") |
| CO-03 | QA validity list | from CRM `equipment.last_qa_date` / `next_due_date` | Filters: Valid / Due ≤ 30 days / Overdue |
| CO-04 | eLORA tracker | `elora_upload` (service_request_item_id, ulr_no, status, uploaded_on) | Pending → Uploaded needs a date |
| CO-05 | RSO register | `client.rso_*` | Missing RSO fields are highlighted |
| CO-06 | Unusual findings | `unusual_finding` (equipment_id, finding, severity, found_on, reported_to_aerb_on, action_taken, status) | Can't close without `action_taken` |
API: `/api/compliance/aerb/{authorisation,licences,qa-validity,elora,rso,findings}`

## 6. c → NABL (CO-07 … CO-13): V22
| ID | Feature | Table | Key rule |
|---|---|---|---|
| CO-07 | Scope | `nabl_scope` | Per modality and parameter |
| CO-08 | ULR register | `ulr_sequence(year, last_no)` + `ulr_register(ulr, year, seq, location, service_request_item_id, status ISSUED/CANCELLED)` | `SELECT … FOR UPDATE` in one transaction: **gap-free, no reuse, read-only**. A cancelled ULR stays in the register |
| CO-09 | Signatories | `signatory` (user_id, modalities text[], valid_from, active) | Seed: Johny P C, RS-QADXE, Technical Manager & RSO |
| CO-10 | PT / ILC | `pt_ilc` (z_score) | |z| > 3 is flagged |
| CO-11 | Measurement uncertainty | `uncertainty` | |
| CO-12 | Audit → NC → CAPA | `audit`, `nonconformity`, `capa` | CAPA can't close without action and closing date |
| CO-13 | Controlled documents | `controlled_document` (doc_no, version, review_due) | Alert 30 days before review |

**ULR format (26 chars, from BECQ's reports):** `NABLT0926TN19488` + `YY` + `L` + `NNNNNNN`, e.g. `NABLT0926TN19488` `26` `0` `0000002`.
- The 16-char prefix is a setting, not hard-coded.
- `L` is the location: 0 = lab, 1 = site.
- The 7-digit number resets to `0000001` every year.

Tests:
- The ULR is 26 chars and the numbers are consecutive.
- The number resets in a new year, and location `1` is at position 19.
- Two threads never get the same number, and a cancelled number is never reissued.

## 7. d → NABH (CO-18 … CO-21): V23
- Client list with readiness score: counts machines with valid QA, a licence and an RSO (e.g. "6/8 ready").
- **Modality-aware:** room survey isn't required for C-Arm, Mobile Radiography or IOPA.
- Per-client checklist page, plus a printable NABH pack (print CSS, PDF later).
- Alert 60 days before `nabh_next_assessment`.
- Mostly reads AERB data. V23 only adds `nabh_checklist_item`, if needed.

## 8. a → Instruments & Calibration (CO-14 … CO-17): V24
- `instrument`, `calibration` (lab, certificate_no, calibrated_on, valid_until), `intermediate_check`, `instrument_usage` (instrument_id, service_request_item_id, test_date).
- Badge: Valid / Due ≤ 45 days / Expired. Calibration is valid until calibrated on + 2 years − 1 day.
- Seed (from the reports, RTI Sweden, valid 21.06.2025–20.06.2027): Piranha 657 Multifunction Meter `CB2-13060093`, Solidose Probe `1310226`.
- **An expired instrument can't be linked to a QA record** (blocked in the service layer, with a test).

## 9. Last: Compliance Home
Cards: QA overdue · eLORA pending · open findings · open CAPA · docs due for review · NABH assessments in the next 60 days · calibrations expiring.
API: `GET /api/compliance/summary`

## 10. Roles and scope
- Roles follow the PRD as written.
- No features beyond the PRD and BECQ's current reports.

## 11. Git workflow
1. `git checkout main && git pull` → `git checkout feature/sasiT1 && git merge main`
2. Small commits: `feat(compliance): add AERB findings API`
3. `git push origin feature/sasiT1`, then a PR into `main` after each part (b, c, d, a). Merge, then pull main again.
4. Never commit `.env`.

## 12. Verification (each part)
- `cd backend && ./mvnw test` passes, and the app starts with Flyway applying the new V*.
- `cd frontend && npm run build` passes.
- Manual run: login → Compliance → add client → machine → QA record → check due date, filters and alerts.
- The rules in sections 5–8 have unit tests (finding close, ULR concurrency, expired instrument block).

## 13. Open questions for the team lead
1. Confirm the V20+ migration split and the 4 CRM change requests with Sureyy.
2. S3 bucket name, region and access keys for dev and production (who creates them?).

(Answered: ULR format, 24-month QA for every modality, PRD roles, CRM owns client/equipment, files in S3.)

## Progress (2026-12-01)
- Done: Step 0 (audit, S3 files), AERB CO-01 (backend + UI), NABL backend (V22): ULR register + generic registers
  (`/api/compliance/registers/{nabl-scope|signatories|pt-ilc|uncertainty|audits|nonconformities|documents}`, `/api/compliance/nabl/ulr`).
- Tests: 28 unit pass; `UlrConcurrencyIT` (becq_test DB) pass.
- NEXT: NABL frontend tab in `frontend/js/compliance/index.js` (reuse the AERB table/form pattern, driven by the register keys).
- Blocked: AERB CO-02..06 and NABH need the CRM branch (`ferature/sureyy`) on main. Instruments skipped for now.
