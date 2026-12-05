# Compliance Module (Module 10): Implementation Plan

Owner: sasidharan-G-R · Branch: `feature/sasiT1`

**Scope (client decision, 2026-12-02):** only **AERB** and **NABL** (the testing equipments). NABL and NABH are not built and no code for them is kept.

## 1. Context
BECQ calibrates hospital X-ray, CT and C-Arm machines and issues QA reports. Compliance tracks BECQ's AERB standing and the test instruments used for QA. Our scope is **Module 10 only**; no features beyond the PRD and BECQ's current reports.

## 2. Team stack
| Layer | Choice |
|---|---|
| Backend | Java 21, Spring Boot 4.2, package `com.becq.qamanager.compliance.<part>` |
| DB access | `JdbcClient` (no JPA); Flyway SQL |
| Migrations | Compliance uses V20 and up; CRM uses the numbers below V20 |
| Files | Saved in PostgreSQL (`stored_file.content`), PDF/JPG/PNG up to 2 MB, type checked from the bytes |
| Roles | `ComplianceAccess`: ADMIN edits; ADMIN and VIEWER read (Quality / Technical Manager roles don't exist yet) |
| Frontend | Plain JS; Compliance is a dropdown in the sidebar (`#compliance/aerb`, `#compliance/instruments` (shown as NABL)) |
| Tests | JUnit; DB tests (`*IT`) run against `becq_test` only |

## 3. Built
All Compliance tables are created by one migration, `V20__compliance_foundation.sql`.
- **Foundation:** `compliance_audit` (append-only), `stored_file`, `FileStorageService`, `GET /api/files/{id}` (Compliance readers only).
- **AERB CO-01:** BECQ's AERB certificate. Type (9 modalities), certificate number, valid from/until, the AERB certificate file, the SRF certificate file (`/{id}/srf-file`), remarks. The row also shows the test report, read from QA & Reports by certificate number (`GET /api/qa-reports/test-reports?certificateNo=...`, shape in `testReports.js`); nothing is uploaded for it and the page works without that module. Status Valid / Expiring (60 days) / Expired. Add, edit, delete; every change audited.

## 4. AERB: still to build (needs the CRM tables on `main`)
| ID | Feature | Source | Key rule |
|---|---|---|---|
| CO-02 | Machine licence / registration status | CRM `equipment` | Flag machines with no licence number or no AERB Equipment Id (`G-XR-` + 6 digits) |
| CO-03 | QA validity list | CRM `equipment.last_qa_date / next_due_date` | Filters: Valid / Due ≤ 30 days / Overdue |
| CO-04 | eLORA tracker | `elora_upload` (service_request_item_id, status, uploaded_on) | Pending → Uploaded needs a date |
| CO-05 | RSO register | CRM `client.rso_*` | Missing RSO details highlighted |
| CO-06 | Unusual findings | `unusual_finding` | Can't close without `action_taken` |

## 5. NABL (testing equipments): built
- `instrument`: name, type, make, model, serial number, range, remarks, valid until, certificate file.
- Status Valid / Due soon (45 days) / Expired.
- Calibration history, intermediate checks and usage history were removed on the client's instruction (2026-12-03). Blocking expired equipment in QA & Reports is not built.

## 6. Git workflow
Small commits `feat(compliance): ...`; push `feature/sasiT1`; PR into `main` per part. Merging to `main` deploys to production, so confirm before merging. Never commit `.env`.

## 7. Verification
- `cd backend && ./mvnw test` passes; `cd frontend && npm run build` passes.
- DB tests: `docker compose exec db createdb -U becq becq_test`, then `./mvnw test`.

## 8. Open questions for the team lead
1. Roles: Quality Manager and Technical Manager (PRD) don't exist in `app_user`. Add them?
