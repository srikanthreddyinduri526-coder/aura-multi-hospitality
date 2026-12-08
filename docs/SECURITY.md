# Security

This document covers three things:
- the controls that are built into Tessera HIS;
- how each one has been checked;
- what must still be done before the system holds real patient data.

"Checked by tests" refers to `npm test` (`tests/*.test.ts`). "Checked in browser" refers to the manual walkthrough recorded in the project's final report.

## Implemented controls

### Accounts and sign-in
- **No self-registration.** Staff and patient accounts are created only through single-use invitations:
  - The invitation link is valid for 72 hours, and only a SHA-256 hash of its token is stored.
  - A patient also confirms their date of birth when activating.
  - Expired, used and revoked invitations are rejected.
  - *Tests:* `security.test.ts` (invite lifecycle, expired and revoked invites).
- **Passwords.** 10–128 characters, any characters, no composition rules (passphrases welcome). Refused: the 9,113 commonly used passwords of 10+ characters from the NCSC top-100k list (`src/server/common-passwords.ts`), and passwords that are mostly a hospital or product word such as "riverbend" or "tessera". Changing a password requires the current password. A reset link is single-use, expires in 1 hour, and signs the account out everywhere.
  - A reset link that could not be e-mailed is withdrawn at once, and the failure is audited without the link.
  - *Tests:* `mail-and-reset.test.ts`: expired token refused; second use refused; every session revoked; the old password stops working.
- **Staff MFA (TOTP) and backup codes.** Staff cannot use the portal until MFA is enrolled. The development waiver `ALLOW_STAFF_WITHOUT_MFA` is ignored unless `APP_ENV` is `development` or `test`. Repeated wrong codes lock the account for 15 minutes. A TOTP code that has been accepted once is refused for the next 2 minutes, so an observed code cannot be replayed (`src/server/mfa.ts`); backup codes are single-use.
  - *Tests:* `mfaRequiredFor` cases in `security.test.ts`; `auth-hardening.test.ts` (code reuse, including 8 concurrent attempts with exactly one success).
- **Sessions.**
  - Cookies are `HttpOnly` and `SameSite=Lax`, `Path=/` with no `Domain`. In production they are `Secure` and use the `__Host-` prefix (`__Host-tessera.session_token`), so a sibling subdomain cannot set or overwrite them. Deploying this change signs everyone out once.
  - Every request is checked against the session table (no cookie cache), so disabling an account or revoking a session takes effect on the next request.
  - Sessions last 12 hours.
  - *Tests:* the "disable revokes sessions" case in `security.test.ts`.
- **Staff idle lock.** After `STAFF_IDLE_TIMEOUT_MINUTES` (default 15) without keyboard or pointer input, the session is locked on the server:
  - pages redirect to `/staff/locked`, actions are refused, and file downloads return 401 until the password is re-entered;
  - a "Still there?" warning appears 2 minutes before;
  - only real user input renews activity, so status polling and page reloads do not keep an unattended workstation signed in;
  - 5 wrong unlock passwords end the session.
  - *Tests:* `idle-session.test.ts`. *Browser:* warning shown; reloads and polls did not extend the session; automatic lock with no patient data on the lock page; direct URLs redirected; download 401; wrong password refused; correct password returned to the original page.
- **Rate limits.** Counters are stored in PostgreSQL, so they hold across server instances. Limits apply per IP and per account for:
  - sign-in and MFA attempts;
  - password reset and change;
  - re-authentication (step-up);
  - invitations;
  - portal appointment requests.
  - *Tests:* `security.test.ts` (throttle).
- **Startup configuration check.** `APP_ENV` must be exactly `development`, `test` or `production` (unset means production); any other value stops the server before it serves a request.
  - In production it also requires a `BETTER_AUTH_SECRET` of at least 32 characters, an https base URL, SMTP over TLS, the ClamAV scanner and `TRUSTED_PROXY_HOPS`, and refuses `DEMO_PASSWORD`.
  - Development-only features (MFA waiver, mail outbox, stub scanner, demo seed) require an exact `development` or `test` value.
  - *Tests:* `runtime-config.test.ts` (the env module, startup hook and seed script all refuse invalid values).

### Authorization
- **Deny by default.**
  - Each role has a fixed permission list (`src/lib/permissions.ts`).
  - Every server action and service function calls `authorize()` before doing anything.
  - Denials are written to the audit log, and pages show a neutral "not available for your role" screen.
  - *Tests:* role denials for cashier, lab, pharmacy and admin, each checked for an audit record. *Browser:* every staff route loaded as each of the 7 roles; no page errors, and every out-of-role page was denied.
- **Care scope.** Clinical access is further limited by care scope:
  - Hospital-wide, own department, or own patients.
  - Nurses are limited to their assigned wards.
  - Enforced in `assertChartAccess` for charts, notes, orders, documents, starting or completing a visit, discharge, bed transfers and care-team changes.
  - Admission detail pages and the patient banner (which shows allergies) use the same scope as patient search.
  - Only active clinicians can be added to a care team, and only by someone who can already see the patient, so care-team membership cannot be used to widen one's own access.
  - *Tests:* scope cases; `care-scope-mutations.test.ts` (out-of-scope transfer, care-team self-add, admission detail and banner). *Browser:* the ICU nurse was refused a General Ward B patient.
- **Separation of duties.**
  - A lab result cannot be released by the person who entered it.
  - Administrators have no clinical or billing access.
  - Nobody can change their own roles.
  - Only administrators can grant administrator rights.
  - Role changes, disabling accounts and MFA resets require re-authentication within the last 10 minutes.
- **Patient isolation.**
  - Portal queries are always filtered by the signed-in patient.
  - Another patient's record returns "not found", never "forbidden", so its existence is not revealed.
  - Patients see documents only after staff publish them; drafts and withdrawn documents are invisible.
  - *Tests:* cross-patient and unpublished/withdrawn document cases. *Browser:* another patient's document, invoice and visit pages, and the file API (404).

### Requests and responses
- **CSRF.** Mutations are Next.js server actions, which reject cross-origin requests by comparing the `Origin` and `Host` headers. Session cookies are `SameSite=Lax`. GET routes do not change data.
- **Content-Security-Policy with a per-request nonce** (`src/proxy.ts`, `src/lib/csp.ts`):
  - `script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, with no `'unsafe-inline'` in production builds;
  - `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`;
  - violations are reported to `/api/csp-report` and logged as `csp.violation`;
  - API responses carry `default-src 'none'; sandbox`.
  - *Browser (production build):* 7 staff roles × 53 URLs plus the patient journey (sign-in, navigation, forms, downloads, printing): 0 violations. Injected inline handlers and `javascript:` URLs were blocked and reported.
- **Other headers** (`next.config.ts`): `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`, Permissions-Policy, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, and HSTS in production builds.
  - *Tests:* `security-headers.test.ts`.
- **Input boundary.** NUL and other control characters (except tab and line breaks) are removed from every form field and search parameter (`src/server/clean-text.ts`, applied in `formToObject` and `one`), so they never reach the database. All database access goes through Prisma with bound parameters.
  - *Tests:* `input-cleaning.test.ts`.
- **Client IP.** `X-Forwarded-For` is trusted only for `TRUSTED_PROXY_HOPS` proxies (default 0, meaning ignored), so a client cannot choose the IP used for rate limits and audit.
- **E-mail.** Invitations and password resets go through SMTP in production, with TLS required and certificates verified. Development uses a database outbox, and SMTP there may only target localhost.- **Untrusted input.**
  - All form input is validated with zod on the server.
  - URL filter values are restricted to known enum values (`src/server/enum-param.ts`), so a crafted link cannot crash a page.
  - *Tests:* `list-filters.test.ts`.

### Files
- **Private storage.** Uploaded documents are stored under `STORAGE_DIR`, outside `public/`, under random names.
- **Upload checks.** Uploads are limited to 5 MB and to PDF, PNG and JPEG, identified by their content (magic bytes), not their filename.
- **Malware scanning and quarantine.**
  - Uploads land in `QUARANTINE_DIR` and are streamed to ClamAV.
  - Only a clean file moves to `STORAGE_DIR` and becomes downloadable or publishable; a database trigger also refuses to publish an unscanned or infected file.
  - Scanner errors retry with backoff, then become FAILED with a manual "Retry scan now".
  - *Tests:* `malware-scan.test.ts` (fake clamd: clean, infected, outage then retry, failure limit, publish blocked). *Browser:* EICAR upload marked infected, no download link, download 404.
- **Downloads** go only through `/api/documents/[id]/file`:
  - Staff need chart permission and care scope; patients only get their own published documents.
  - Every download is audited.
  - Responses are sent as attachments with `no-store`, `nosniff` and a sandbox CSP.
  - Only files with a clean scan are served.
  - *Tests:* upload validation.

### Audit and data integrity
- **Append-only audit log.** The `AuditEvent` table refuses `UPDATE`, `DELETE` and `TRUNCATE` through database triggers. Lab results, note versions, stock movements and invoice lines are append-only in the same way. Payments and invoices have protected fields.
  - *Tests:* the append-only case. Also checked on a restored copy (see BACKUP.md).
- **Separate database roles.**
  - The web app connects as a runtime role that owns nothing and has table-by-table rights: no DDL, no TRUNCATE, and only SELECT and INSERT on audit and history tables (`scripts/db-grants.mjs`, `scripts/db-roles.mjs`).
  - Migrations run as the owner through `MIGRATE_DATABASE_URL`.
  - *Tests:* `db-roles.test.ts`. The matrix covers every table. The runtime-role cases run when `TEST_RUNTIME_DATABASE_URL` is set; they have not yet run here (see "Before production use").
- **Concurrency rules enforced by the database:**
  - clinician double-booking: an exclusion constraint;
  - one patient per bed and one active admission per patient: partial unique indexes;
  - stock never negative and no over-dispensing: guarded updates plus CHECK constraints;
  - payments never above the balance: a guarded update;
  - safe retries: idempotency keys on registration, invoices, payments and dispensing.
  - confirmed appointments cannot be booked or confirmed for a time that has already passed (5 minutes' grace).
  - *Tests:* `concurrency.test.ts` (11 races), `workflow-integrity.test.ts`.

## Security assessment

The application was assessed against OWASP ASVS 5.0.0 and the OWASP WSTG v4.2 on 2026-12-08, in an isolated local staging environment with synthetic data. Findings, fixes, retest evidence and untested areas are in [SECURITY-ASSESSMENT-2026-12-08.md](SECURITY-ASSESSMENT-2026-12-08.md).

## Before production use (remaining work)

The controls are implemented, but these items depend on the deployment environment or on hospital decisions. Until they are done the system is suitable only for synthetic or demo data. See [DEPLOYMENT.md](DEPLOYMENT.md) for how to configure and verify each one.

1. **TLS and the reverse proxy.** Terminate HTTPS and set `APP_ENV=production` and `TRUSTED_PROXY_HOPS`. The application port must be reachable only from the proxy, and the proxy must overwrite `X-Forwarded-For` and drop any client-supplied `X-Forwarded-Host`. Verify headers, cookies and client IPs on the real host.
2. **SMTP relay.** Supply relay details and verify delivery, SPF and DKIM.
3. **ClamAV.** Run `clamd` with signature updates, and schedule `npm run scan:pending` every 5 minutes.
4. **Database roles.** Have an administrator create `hims_app` (`npm run db:roles`) and run the test suite with `TEST_RUNTIME_DATABASE_URL`. This could not be done on the development workstation (no `CREATEROLE`).
5. **Encryption at rest.** Encrypted volumes or services for PostgreSQL, `STORAGE_DIR` and `QUARANTINE_DIR`. Backups are encrypted by the backup script; keep the key apart from them.
6. **Monitoring.** `/api/health`, log shipping and the alerts listed in DEPLOYMENT.md §7. Set retention rules for the audit and throttle tables.
7. **Restore in the target environment.** Repeat the restore test from BACKUP.md on the production platform.
8. **Breached-password screening.** The common-password list is local. Checking new passwords against a breach corpus (for example the k-anonymity Pwned Passwords range API) needs an outbound-service decision.
9. **Policy decisions.** Patient MFA, laboratory billing timing, room-charge rules and the idle timeout. See [POLICY-DECISIONS.md](POLICY-DECISIONS.md).

## Reporting

Report suspected vulnerabilities to the hospital IT security contact. Do not include patient data in reports.
