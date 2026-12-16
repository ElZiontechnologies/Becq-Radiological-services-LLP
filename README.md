# BECQ QA Manager

Internal web app for Becq Radiological Service Provider LLP.

```
frontend/            Frontend server: pages, styles, scripts, images (Vite; Nginx in production)
backend/             Backend server: Java API for sign-in, sessions and security (Spring Boot)
docker-compose.yml   PostgreSQL database for development
```

The frontend and backend are separate servers. The browser only talks to the frontend server,
which forwards every `/api` request to the backend. The backend listens on `127.0.0.1` only, so
it can't be reached from the network directly.

```
Browser ──> Frontend server (5173 dev / 443 prod) ──/api──> Backend server (8080) ──> PostgreSQL
```

## Tech stack

| Layer | Choice |
|---|---|
| Backend language | Java 21 (LTS) |
| Backend framework | Spring Boot 4.2, Spring Security 7 |
| Database | PostgreSQL 18 |
| Schema migrations | Flyway (`backend/src/main/resources/db/migration`) |
| Sessions | Spring Session JDBC, stored in PostgreSQL |
| Password hashing | Argon2id (BouncyCastle) |
| Backend build | Maven (wrapper included, no install needed) |
| Frontend | HTML, CSS and JavaScript |
| Frontend server | Vite 8 in development, Nginx in production (`frontend/nginx.conf`) |

## Run it locally

Requirements: Java 21, Node.js 22.12 or newer, and Docker.

1. Create your settings file and set a database password:
   ```bash
   cp .env.example .env
   openssl rand -base64 32   # paste the result into DB_PASSWORD in .env
   ```
2. In `.env`, set `BOOTSTRAP_ADMIN_USERNAME` and `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters, not containing the username). This creates the first administrator. There are no built-in accounts.
3. Start the database:
   ```bash
   docker compose up -d
   ```
4. Start the backend server (terminal 1):
   ```bash
   cd backend
   ./mvnw spring-boot:run
   ```
5. Start the frontend server (terminal 2):
   ```bash
   cd frontend
   npm install      # first time only
   npm run dev
   ```
6. Open http://localhost:5173 and sign in.
7. Delete the two `BOOTSTRAP_ADMIN_*` values from `.env`. The account stays in the database.

Optional: load sample clients, machines and requests (development only, into an empty CRM):

```bash
docker compose exec -T db psql -U becq -d becq -v ON_ERROR_STOP=1 -1 < docs/crm-dev-seed.sql
```

Optional: demo data made by running the whole flow through the API (development or demo copy only, into a fresh
database, with the backend running). Six hospitals and 17 machines go through SRF → signed copy → approval → visit →
QA report → ULR → invoice → receipt, so every machine has an issued QA report and ULR, every request carries the
hospital's SRF number and every receipt its UTR:

```bash
BECQ_URL=http://127.0.0.1:8080 BECQ_ADMIN_USER=<admin username> BECQ_ADMIN_PASSWORD=<admin password> \
DEMO_USER_PASSWORD=<password for the demo staff logins> node docs/demo-flow-seed.mjs
```

The CRM modules are described in [docs/CRM_MODULES.md](docs/CRM_MODULES.md), including how to run the tests.

Ports are set in `.env` with `FRONTEND_PORT` and `BACKEND_PORT`. Frontend edits show up immediately in the browser.

## Guide for coding agents (Codex and others)

Read this section before changing code. More detail per module: [docs/CRM_MODULES.md](docs/CRM_MODULES.md),
[docs/SCHEDULER.md](docs/SCHEDULER.md), [docs/ACCOUNTS.md](docs/ACCOUNTS.md).

### Where things are

```
frontend/index.html                 One page; the app shell (sidebar, top bar, #view)
frontend/js/app.js                  Router: ROUTES (sidebar), PAGES (route -> page function), sign-in
frontend/js/core.js                 Shared helpers: get/post/put, esc, field/input/select, table, modal, toast,
                                    badge, pageHead, fmtDate, today, busy (save + show server errors), printHtml
frontend/js/views/*.js              One file per module: dashboard, clients, equipment, service, scheduler, accounts, shared
frontend/js/money.js                rupees(), amount in words, invoice totals (no DOM, tested with node --test)
frontend/css/styles.css, crm.css    Base look and shared components; module CSS in scheduler.css, accounts.css
backend/src/main/java/com/becq/qamanager/
  auth/                             Sign-in, sessions, SessionUser (id, role)
  crm/                              Clients, equipment, service requests (+ common/: ApiException, Checks, JsonRow, Access)
  scheduler/                        Engineer visits
  accounts/                         Invoices, quotations, receipts, notes, expenses, GST, business details
  dashboard/                        Read-only figures for the home page
backend/src/main/resources/db/migration/   Flyway migrations V1 ... V12
backend/src/test/java/...           Integration tests on a real PostgreSQL (extend CrmIntegrationTest)
```

### How a page is built

- A route is a sidebar key in `ROUTES` in `app.js`. A route with no entry in `PAGES` shows "Coming soon".
  To add a page: write `export function xPage(box, { params, query })` in `frontend/js/views/x.js`, import it in
  `app.js` and add it to `PAGES`. `#x/a/b?k=v` gives `params = ['a', 'b']` and `query.get('k')`.
- Render with template strings into `box.innerHTML`. Wrap the work in `load(box, () => ...)` from `views/shared.js`
  (skeleton, then the page, or a retry message on an API error). Start with `pageHead(title, actions, subtitle)`.
- Escape every value from the server with `esc()`. Money with `rupees()`, dates with `fmtDate()`.
- Saves go through `busy(button, async () => { await post(...) }, form)`: server errors with a `field` show under
  the matching `field(name, ...)`, others as a toast.
- **No inline styles and no inline scripts**: the Content Security Policy blocks `style="..."` and `<script>`.
  Put CSS in a `.css` file (link new ones in `index.html`). Setting `element.style.x` from JavaScript is fine.
- No frameworks or chart libraries are used; draw charts with SVG or CSS. Add a dependency only if really needed.
- Look and feel: reuse `.btn`, `.btn.pri`, `.badge` (grey, blue, green, amber, red), `.tbl` via `table()`, `.note`,
  `.strip.cards .stat`, `.filters`, `.tabs`. Font Geist; colours are CSS variables in `styles.css` and `crm.css`.

### How an API is built

- One package per module: `XController` (`@RequestMapping("/api/x")`), `XService` with SQL through Spring
  `JdbcClient` (no JPA), rows returned as maps with `JsonRow.MAPPER` (camelCase JSON keys via `AS "camelCase"`).
- Every service method takes the `SessionUser` and checks the role first, as `AccountsAccess` and
  `SchedulerAccess` do. Roles: `ADMIN`, `ENGINEER`, `ACCOUNTS`, `VIEWER`. **Engineers never see money.**
- Refuse bad input with `ApiException.invalid("field", "Message for the user")`; 404 with `ApiException.notFound`.
- Schema changes: add a new migration `V13__what.sql` (next free number). Never edit an existing migration.
- Write changes in a `@Transactional` method and record them with the module's audit, as the services do.

### The Dashboard

The home page, by role (Admin, Technical Manager, QA Engineer, Quality Manager, Accounts, Viewer):
`frontend/js/views/dashboard.js` (page and filters), `dashboard-widgets.js` (cards and panels),
`dashboard-charts.js` (SVG charts, date ranges) and `frontend/css/dashboard.css`. Backend: `dashboard/`
(`GET /api/dashboard` current figures, `GET /api/dashboard/period?from&to&clientId&modality` for the chosen period,
plus drill-down lists). It only reads other modules' tables; writes and rules stay in their own modules.
Money goes only to roles in `Access.MONEY_READ`; engineers see only their own visits and QA work.
Tests: `DashboardModuleTest`. The "awaiting review" and "returned reports" cards are placeholders until the
QA report review workflow exists.

Other APIs to reuse instead of copying data: `/api/clients`, `/api/equipment`, `/api/requests`, `/api/scheduler`,
`/api/accounts/counts`, `/api/accounts/outstanding`, `/api/accounts/gst-summary`. Check exact paths in each
`*Controller.java`.

### Run, test and check

```bash
docker compose up -d                                   # database
cd backend && ./mvnw spring-boot:run                   # API on BACKEND_PORT (8080)
cd frontend && npm run dev                             # app on FRONTEND_PORT (5173)
cd backend && ./mvnw test                              # all backend tests (needs the database running)
cd backend && ./mvnw test -Dtest='AccountsPhaseTwoTest' # one test class
cd frontend && node --test test/money.test.js          # frontend unit tests, one file at a time
cd frontend && npm run build                           # must build without errors
```

On this Windows machine set `JAVA_HOME` to the JDK 21 folder first if `./mvnw` says it is not defined.

### Rules

- Real data only: do not add sample, seed or demo data when running the app (the seed SQL is for an empty dev DB).
- Keep the user's wording simple and Indian-English (₹, lakh/crore, DD Mon YYYY dates, GSTIN, SAC).
- Git: work on the branch `feature/xavier`, never on `main`. Commit or push only when asked.
- No AI attribution anywhere: no `Co-Authored-By` lines, no "Generated with ..." text in commits, PRs, code or docs.
- Never commit `.env` or other secrets.

## Security

- **Passwords** are hashed with Argon2id at the OWASP baseline (19 MiB memory, 2 iterations). Older hashes upgrade automatically on the next sign-in.
- **Sessions** are stored on the server and identified by an `HttpOnly`, `SameSite=Strict` cookie (also `Secure` in production). A session ends after 30 minutes without activity or on sign-out. Each sign-in gets a new session ID, which prevents session fixation.
- **CSRF**: every POST must send the `XSRF-TOKEN` cookie value back in the `X-XSRF-TOKEN` header.
- **Brute-force protection**: an account locks for 15 minutes after 5 wrong passwords in a row. One IP address gets at most 20 failed attempts per 15 minutes.
- **No username enumeration**: wrong usernames and wrong passwords return the same message and take the same time.
- **Audit log**: every sign-in, failure, lockout and sign-out is written to the `auth_audit` table with the visitor's IP address and browser.
- **Isolation**: the backend listens on `127.0.0.1` only and allows no cross-origin requests. Only the frontend server can reach it.
- **Headers**: the frontend server sends a strict Content Security Policy (only the app's own scripts run), HSTS, `X-Frame-Options: DENY`, `nosniff`, a referrer policy and a permissions policy. The API sends `default-src 'none'`.
- **Secrets** stay in `.env`, which git ignores. The database port only listens on this computer.
- **Defaults**: there are no default accounts, and anything not explicitly allowed is denied.

## Production

1. **Backend**: `cd backend && ./mvnw package`, then run `java -jar target/qa-manager-0.1.0-SNAPSHOT.jar` with `COOKIE_SECURE=true` and the database settings as environment variables.
2. **Frontend**: `cd frontend && npm ci && npm run build`, then copy `dist/` to the web server.
3. **Nginx**: use `frontend/nginx.conf`. Set your domain, TLS certificate and `dist` path. It serves the site over HTTPS, sends the security headers and forwards `/api` to the backend.
4. Use a managed PostgreSQL or a separate server with backups, and a strong unique `DB_PASSWORD`.
   The backend must connect as an ordinary role that owns the tables, never as a superuser: PostgreSQL skips
   row-level security (migration V57) for superusers. Check with `SELECT rolsuper FROM pg_roles WHERE rolname = current_user;`.
5. If you run more than one backend instance, move the per-IP limit in `LoginAttemptLimiter` to a shared store such as Redis.
