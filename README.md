# BECQ QA Manager

Internal web app for Becq Radiological Service Provider LLP.

```
frontend/            Frontend server: pages, styles, scripts, images (Vite; Nginx in production)
backend/             Backend server: Java API for sign-in, sessions, security and QA reports (Spring Boot)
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
2. Start the database:
   ```bash
   docker compose up -d
   ```
3. Start the backend server (terminal 1):
   ```bash
   cd backend
   ./mvnw spring-boot:run
   ```
4. Start the frontend server (terminal 2):
   ```bash
   cd frontend
   npm install      # first time only
   npm run dev
   ```
5. Open http://localhost:5173. The first time, the page asks you to create the administrator account
   (password at least 12 characters, not containing the username). After that it shows the sign-in page.

Ports are set in `.env` with `FRONTEND_PORT` and `BACKEND_PORT`. Frontend edits show up immediately in the browser.

## Reports

QA test reports for 9 modalities: fixed, mobile and C-arm radiography, cath lab, mammography, IOPA, OPG, CBCT and BMD.

- Engineers enter the readings for each test. Results are calculated on the server (`backend/.../reports/calculation`) against the AERB tolerances as they type.
- Workflow: draft → submitted → returned or authorised. Authorising assigns the next ULR and locks the report. An amendment keeps the ULR and raises the version.
- Administrators and Technical Managers review and authorise. QA Engineers create and submit reports and record eLORA uploads. Accounts and Viewers see issued reports.
- Company details, ULR prefix and numbering, report text, QR code, signature and seal are under Reports → Report settings (administrators only). Issued reports keep the settings they were issued with.
- Reports print to A4 from the browser (Print / Save as PDF).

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
- **First administrator**: until the first account exists, anyone who can open the site can create it. Create it as soon as a new installation is reachable.

## Production

1. **Backend**: `cd backend && ./mvnw package`, then run `java -jar target/qa-manager-0.1.0-SNAPSHOT.jar` with `COOKIE_SECURE=true` and the database settings as environment variables.
2. **Frontend**: `cd frontend && npm ci && npm run build`, then copy `dist/` to the web server.
3. **Nginx**: use `frontend/nginx.conf`. Set your domain, TLS certificate and `dist` path. It serves the site over HTTPS, sends the security headers and forwards `/api` to the backend.
4. Use a managed PostgreSQL or a separate server with backups, and a strong unique `DB_PASSWORD`.
5. If you run more than one backend instance, move the per-IP limit in `LoginAttemptLimiter` to a shared store such as Redis.
