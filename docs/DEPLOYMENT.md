# Deployment and operations

This guide is for the hospital IT team that will run Tessera HIS. It covers:
- what the production environment must provide;
- how to configure the application for it;
- how to check each part before real patient data is entered.

Section 9 lists the hosting and service details that are **still needed**. Until they are supplied, every item below has been checked only on a development workstation with synthetic data.

## 1. Startup configuration check

The server validates its configuration before it serves the first request (`src/instrumentation.ts`, rules in `src/lib/runtime-config.ts`). If anything is wrong it logs each problem and exits with status 1.

| Setting | Rule |
|---|---|
| `APP_ENV` | Exactly `development`, `test` or `production`. **Unset means production.** Any other spelling (`prod`, `Production`, `staging`, extra spaces) stops the server; it never falls back to development behaviour. |
| `BETTER_AUTH_SECRET` | Production: at least 32 characters |
| `BETTER_AUTH_URL` | Production: must start with `https://` |
| `DEMO_PASSWORD` | Production: must not be set |
| `TRUSTED_PROXY_HOPS` | Production: 1–5 (see §2) |
| `MAIL_TRANSPORT` | Production: must be `smtp` with TLS (see §5) |
| `MALWARE_SCANNER` | Production: must be `clamd` (see §6) |
| `STAFF_IDLE_TIMEOUT_MINUTES` | 2–120 whole minutes, default 15 |

Development-only features are enabled only when `APP_ENV` is exactly `development` or `test`:
- the staff MFA waiver;
- the development mail outbox;
- the stub scanner;
- the demo seed (`npm run db:seed` refuses otherwise).

*Checked by:* `tests/runtime-config.test.ts`. It starts the real server modules with invalid values and confirms that they refuse to load.

**Verify after deployment:** start once with `APP_ENV=prod` and confirm the service fails with "APP_ENV must be exactly one of…". Then restore the correct value.

## 2. HTTPS and the reverse proxy

The application listens on plain HTTP (`npm start`, port 3000) and must sit behind a reverse proxy or load balancer that terminates TLS.

**Proxy requirements**
- Serve only HTTPS (TLS 1.2 or later), and redirect port 80 to 443.
- Forward `Host` unchanged. Server actions compare `Origin` with `Host` (or `X-Forwarded-Host`) to stop cross-site form posts.
- **Drop any client-supplied `X-Forwarded-Host`**, or set it to the public host yourself.
- **Make the application port reachable only from the proxy** (firewall or a private network). A client that reaches port 3000 directly bypasses the `X-Forwarded-For` handling and can choose the IP used for rate limits and audit.
- **Overwrite `X-Forwarded-For`**, or append the client address to it. Never pass a client-supplied value through unchecked. Set `TRUSTED_PROXY_HOPS` to the number of proxies that append to the header:
  - 1 for a single nginx, Caddy or IIS ARR in front of the app;
  - 2 for a cloud load balancer followed by nginx.
- The app takes the address that is `TRUSTED_PROXY_HOPS` entries from the right. That address is used for per-IP rate limits and audit IP addresses. A malformed or too-short header counts as "unknown"; per-account limits still apply.
- Allow request bodies of at least 6 MB (document uploads are limited to 5 MB).
- Do not cache any response from `/staff`, `/patient` or `/api`.

**What production mode adds**
- `Secure` session cookies with the `__Host-` prefix (`__Host-tessera.session_token`). The first deployment of this change signs every user out once.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains`.
- `upgrade-insecure-requests` in the Content-Security-Policy.

**Content-Security-Policy**
- Set by `src/proxy.ts` on every page, with a fresh nonce per request: `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`.
- API responses get `default-src 'none'; sandbox`.
- The proxy must not add, replace or strip the CSP header.

**Verify after deployment**
1. `curl -sI https://<host>/staff/sign-in` shows:
   - `strict-transport-security`;
   - a `content-security-policy` with a `nonce-` value that changes on every request;
   - `x-frame-options: DENY`.
2. Signing in sets `__Host-tessera.session_token` with `Path=/; Secure; HttpOnly; SameSite=Lax` and no `Domain`.
   The response headers also include `cross-origin-opener-policy: same-origin`.
3. Make two failed sign-ins from one client. In the audit log (`/staff/security/audit`) the IP shown must be the client's real address, not the proxy's.
4. Send `X-Forwarded-For: 203.0.113.9` from a client. The audit log must still show the client's real address.
5. From outside the proxy host, confirm that the application port (3000) cannot be reached.
6. Do one pass of the browser checks in §8.

**More than one application instance**
- Set one `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (a base64 AES key: `openssl rand -base64 32`) both when running `npm run build` and on every instance, and deploy that same build to all of them. Otherwise a form rendered by one instance can fail when it is submitted to another. Keep the key with the other secrets.
- Sessions, rate limits and the TOTP reuse check are kept in PostgreSQL, so they work across instances without sticky sessions.

## 3. Encryption at rest

The database, `STORAGE_DIR`, `QUARANTINE_DIR` and backups all contain patient data. The application does not encrypt them itself; the platform must:

| Data | Requirement |
|---|---|
| PostgreSQL data directory and WAL | Encrypted volume (BitLocker, LUKS, or the cloud provider's disk encryption with a hospital-managed key), or a managed PostgreSQL service with encryption at rest |
| `STORAGE_DIR`, `QUARANTINE_DIR` | On an encrypted volume. Readable and writable only by the application's service account. Never inside the web root. |
| Backups | Encrypted by `npm run backup` with `BACKUP_ENCRYPTION_KEY` (AES-256-GCM), then copied to separate storage (see BACKUP.md) |
| Database connections | If the database is on another host, use `sslmode=verify-full` in `DATABASE_URL` and `MIGRATE_DATABASE_URL` |

**Verify after deployment:** record the encryption status of each volume, for example `manage-bde -status` or `cryptsetup status`, and the database provider's encryption setting, in the go-live checklist.

## 4. Database roles

Two roles keep the web application from changing the schema or deleting audit records.

| Role | Used by | Privileges |
|---|---|---|
| `hims_migrator` (owner) | `npm run db:migrate`, `npm run db:grants`, `npm run backup` | Owns the schema and all tables |
| `hims_app` (runtime) | The web application (`DATABASE_URL`) | `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`, owns nothing. Table-by-table rights (see `scripts/db-grants.mjs`). |

Runtime privileges:
- `SELECT, INSERT, UPDATE, DELETE` only on `session`, `verification`, `twoFactor` and `AuthThrottle`.
- `DELETE` on `StaffWard`.
- `SELECT, INSERT` only on the append-only records: `AuditEvent`, `ClinicalNoteVersion`, `LabResult`, `Vital`, `Dispense`, `DispenseLine`, `StockMovement`, `InvoiceLine`, `PatientAccount` and `DevOutbox`.
- `SELECT, INSERT, UPDATE` on everything else.
- No `TRUNCATE`, `REFERENCES` or `TRIGGER` anywhere.
- No access to `_prisma_migrations`.
- `CREATE` on schema `public` is revoked from `PUBLIC`.

Database triggers also refuse `UPDATE`, `DELETE` and `TRUNCATE` on audit and history tables, even from the owner.

**Setup (one time, by a database administrator)**
```bash
# 1. As an administrator: create the owner role and the database it owns
#    (CREATE ROLE hims_migrator LOGIN PASSWORD '…'; CREATE DATABASE hims OWNER hims_migrator;)
# 2. Create the runtime role and apply grants
DB_ADMIN_URL=postgresql://<admin>@<db-host>/postgres \
MIGRATE_DATABASE_URL=postgresql://hims_migrator:…@<db-host>/hims \
RUNTIME_DB_PASSWORD=<generated> \
  npm run db:roles
```

**Every release**
```bash
MIGRATE_DATABASE_URL=postgresql://hims_migrator:…@<db-host>/hims npm run db:migrate
MIGRATE_DATABASE_URL=postgresql://hims_migrator:…@<db-host>/hims npm run db:grants
```
`db:grants` fails if a table has no entry in the grants matrix. A migration that adds a table therefore cannot reach production without a decision about its privileges.

**Verify**
1. Run the integration tests as the runtime role:
   ```bash
   TEST_RUNTIME_DATABASE_URL=postgresql://hims_app:…@<db-host>/hims_test npm test
   ```
   With this variable set, the 4 runtime-role cases in `tests/db-roles.test.ts` run instead of being skipped. As the runtime role, they check that:
   - DDL fails;
   - `UPDATE`, `DELETE` and `TRUNCATE` on audit and history tables fail;
   - audit inserts, session deletion and sequence use succeed.

   The rest of the suite runs with the same role.
2. In production: `psql "$DATABASE_URL" -c 'CREATE TABLE x(i int)'` must fail with "permission denied for schema public".

*Status on the development workstation:* the local database user has no `CREATEROLE`, so `hims_app` could not be created there. The grants matrix is checked (`npm run db:grants -- --check`, and the matrix tests), but the runtime-role tests have **not yet run**. They need an administrator connection.

## 5. E-mail (invitations and password resets)

| `MAIL_TRANSPORT` | Use |
|---|---|
| `outbox` (default in development/test) | Messages are stored in the database and shown at `/dev/outbox`. Nothing leaves the machine. Refused in production. |
| `smtp` (required in production) | Sent through the hospital's SMTP relay |

**SMTP**
- Settings: `SMTP_HOST`, `SMTP_PORT` (587 by default), `SMTP_SECURE` (implicit TLS on 465), `SMTP_USER`/`SMTP_PASSWORD` (set both or neither), `MAIL_FROM`, `SMTP_TIMEOUT_MS`.
- In production, TLS is required (STARTTLS or implicit) and certificates are verified. A relay that does not offer TLS is refused.
- Outside production, SMTP may only target `localhost`, so a developer machine cannot e-mail real addresses.

**Delivery failures**
- On failure the user sees an error.
- The server logs a JSON `mail.delivery_failed` line, and the audit log records a `mail.delivery_failed` FAILURE with the purpose and reason. The link itself is never logged.
- A password-reset link that could not be delivered is withdrawn immediately.

**Verify after deployment**
- Invite a test staff account at a mailbox you control, and request a password reset for it.
- Confirm both arrive with `https://<host>/…` links and that the sender domain passes SPF and DKIM.
- Use the reset link twice: the second use must be refused.

## 6. Malware scanning

Uploads are written to `QUARANTINE_DIR` with scan status `PENDING` and scanned immediately:

| Result | Effect |
|---|---|
| Clean | Moved to `STORAGE_DIR`, status `CLEAN`. Only now downloadable or publishable to the patient portal. |
| Infected | Stays in quarantine, status `INFECTED`, audited as DENIED. It can never be downloaded or published; a database trigger also blocks publishing. |
| Scanner error | Status stays `PENDING`, and retries back off: 1, 2, 4, 8 minutes. After `SCAN_MAX_ATTEMPTS` (default 5) the status becomes `FAILED`. Staff with publish rights can press "Retry scan now". |

**Production settings**
- `MALWARE_SCANNER=clamd`, `CLAMD_HOST`, `CLAMD_PORT` (default 3310), `CLAMD_TIMEOUT_MS`.
- Run ClamAV (`clamd` plus `freshclam`) on the same host or a private network segment. Set `StreamMaxLength` to at least 6 MB.

**Scheduled job (required)**
- Run `npm run scan:pending` every 5 minutes. Use systemd timer, cron or Windows Task Scheduler, with the same environment as the app.
- It retries scans that are due and prints a JSON summary.

**Verify after deployment**
- Upload the EICAR test file (`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`, saved as a `.pdf` name with a PDF header line before it) to a test patient. It must show "Malware detected" with no download link.
- Stop `clamd`, upload a clean PDF, and confirm it shows "waiting for security check". Start `clamd`, then run `npm run scan:pending` or press Retry, and confirm it becomes available.

## 7. Monitoring

| Signal | Source | Suggested alert |
|---|---|---|
| Availability | `GET /api/health`: 200 `{"status":"ok"}` or 503 `{"status":"degraded"}` | 2 consecutive failures |
| Detail | Same URL with `Authorization: Bearer $HEALTH_TOKEN`: database, storage and quarantine writability, `scansOverdue`, `scansFailed`, `infectedLast24h` (counts only, no patient data) | `scansOverdue > 0` for 30 min; `scansFailed > 0`; `infectedLast24h > 0` (inform IT security) |
| Configuration refusal | Process exit with "Refusing to start: invalid configuration" | Any occurrence |
| Mail failures | JSON log lines with `"event":"mail.delivery_failed"` | Any occurrence |
| Scan problems | JSON log lines `"event":"document.scan_error"` (with `final: true` when the file is marked FAILED) and `"event":"document.infected"` | Any `document.infected`; any `final: true` |
| CSP violations | JSON log lines `"event":"csp.violation"` (from `/api/csp-report`) | A burst after a release can mean a broken page; a steady trickle can mean injection attempts |
| Security events | Audit log (`/staff/security/audit`): DENIED and FAILURE outcomes of `auth.sign_in`, `auth.mfa_verify` and `auth.unlock` | Repeated denials from one account or IP |
| Database | Disk space, connections, replication or backup age | Provider defaults |
| Backups | Age of the newest encrypted backup in off-site storage | Older than 26 hours |

Logs go to stdout and stderr. Ship them to the hospital's log store, keep them as long as the audit policy requires, and restrict access to IT security.

## 8. Go-live verification checklist

Run against the real deployment with a synthetic test patient before any real data is entered:

1. Startup check: misconfiguration refused (§1).
2. Headers, TLS, cookies and client IP (§2).
3. Sign in as one staff account per role. Open the main pages, a form, a document download, and print an invoice and a lab report. The browser console must show no CSP violations, and `/api/csp-report` must log nothing.
4. Idle lock:
   - leave a staff workstation untouched for the configured timeout and confirm the "Still there?" warning, then the lock screen;
   - confirm unlocking with the password returns to the same page.
5. Mail delivery and reset-link single use (§5).
6. Malware scan, clean and EICAR (§6).
7. Runtime role cannot run DDL (§4).
8. Take an encrypted backup and **restore it into a new database on the production platform** (BACKUP.md). Compare the row counts, then sign in to the restored copy. Record the result in BACKUP.md.
9. Monitoring alerts fire. For example, stop `clamd` for 30 minutes on a test upload.

## 9. Details still needed from the hospital

| Item | Needed for |
|---|---|
| Hosting platform (on-premises servers or cloud provider and region), operating system, and who administers it | Everything below |
| Public host name and TLS certificate source (internal CA, Let's Encrypt, or purchased) | §2, `BETTER_AUTH_URL` |
| Reverse-proxy or load-balancer product and number of hops | `TRUSTED_PROXY_HOPS` |
| PostgreSQL service (self-managed or managed), version, encryption setting, administrator contact | §3, §4 |
| Volume or object storage for documents, and its encryption | §3 |
| SMTP relay host, port, TLS mode, credentials, sender address and domain (SPF/DKIM) | §5 |
| ClamAV host (or approved alternative scanner) and signature-update policy | §6 |
| Off-site backup storage with write-once or separate-account protection; key custodian(s) for `BACKUP_ENCRYPTION_KEY` | BACKUP.md |
| Log store, monitoring or alerting system, and on-call contact | §7 |
| Approved idle-timeout value and the open policy decisions | POLICY-DECISIONS.md |
