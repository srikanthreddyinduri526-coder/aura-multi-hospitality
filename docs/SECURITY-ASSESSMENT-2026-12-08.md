# Security assessment — 2026-12-08

Tessera hospital information system, assessed against OWASP ASVS 5.0.0 and the OWASP Web Security Testing Guide v4.2.

## 1. Summary

- **Scope.** The whole application: staff and patient portals, server actions, API routes, uploads and downloads, workflows, configuration, dependencies and the database layer.
- **Where.** An isolated local staging environment with synthetic data only, and one account per role. No production or hospital system was touched.
- **Findings.** 9 vulnerabilities were confirmed:
  - 2 High (SEC-01, SEC-02);
  - 3 Medium (SEC-03, SEC-04, SEC-05);
  - 4 Low (SEC-06 to SEC-09).
- **Status.** All 9 are fixed, covered by regression tests, and retested in staging on a production build.
- **Remaining.** 5 issues are documented in §6, and some areas could not be tested at all (§7). The main gaps:
  - OWASP ZAP, gitleaks and OSV-Scanner could not be run: this workstation's permission policy blocked downloading them;
  - there is no target deployment yet.
- **Production readiness.** No control has been verified in a production environment, because none exists yet. Every result here applies to the local staging build only. See §8.

## 2. Environment and method

**Staging environment (local, isolated)**
- The production build (`next build`) running with `APP_ENV=production` behind a local TLS-terminating reverse proxy (`https://localhost:3443`, self-signed certificate) with `TRUSTED_PROXY_HOPS=1`. The proxy overwrites `X-Forwarded-For`.
- A dedicated database, `hims_stage` on PostgreSQL 18.6, migrated and loaded with the synthetic seed data.
- Local stand-ins for:
  - an SMTP relay with STARTTLS, which captured the mail;
  - a ClamAV-compatible `clamd`, which flags the EICAR test signature.
- Separate private and quarantine storage folders.
- 9 staff accounts (administrator, receptionist, doctor, general-ward nurse, ICU nurse, laboratory lead, laboratory technician, pharmacist, cashier) and 3 patient accounts.
- Every staff account has TOTP MFA enrolled.

**Method**
- Every protected operation was called directly, as a real attacker would, not only through the user interface:
  - server actions were posted with their `Next-Action` identifiers, using IDs from the build manifest;
  - pages and API routes were requested over HTTPS with each role's session cookie.
- Scenario tests were scripted, then each result was triaged by hand. A failure was confirmed by checking the database and the application code before it was recorded as a finding.
- Each fix was verified three ways:
  1. a regression test that fails on the old code and passes on the fixed code;
  2. the full unit and integration suite;
  3. a retest of the original attack against a new production build in staging.

**How results are labelled**
- *Automated (tool):* produced by a scanner or analyser without test design: dependency audit, SAST, secret-pattern scan, crawler and fuzzer.
- *Scripted (manual design):* attack scenarios written by hand for this application, run as scripts against staging, with every outcome checked by hand.
- *Manual (review):* code or configuration reading, without a dynamic test.

## 3. Standards and tool versions

| Item | Version |
|---|---|
| OWASP Application Security Verification Standard | 5.0.0, 345 requirements (official CSV) |
| OWASP Web Security Testing Guide | v4.2 checklist, 97 tests |
| Node.js / npm | 24.19.0 / 11.17.0 |
| Next.js / React | 16.5.1 / 19.3.1 |
| Better Auth / Prisma / Zod | 1.7.30 / 7.10.1 / 4.6.7 |
| PostgreSQL | 18.6 |
| Vitest (regression suite) | 5.1.2 |
| ESLint + eslint-plugin-security (SAST) | 10.16.0 + 4.2.1 |
| `npm audit` / `npm audit signatures` | npm 11.17.0 |
| OpenSSL (staging certificate) | 3.5.7 |
| Secret scan | custom pattern scanner, 10 rules (stand-in for gitleaks) |
| Dynamic scan | custom authenticated crawler and fuzzer (stand-in for OWASP ZAP) |
| Browser check | Chromium through the Playwright MCP server |

## 4. Findings

| ID | Severity | Component | ASVS 5.0.0 | WSTG v4.2 | Status |
|---|---|---|---|---|---|
| SEC-01 | High | Bed transfer: `transferBed`, `src/server/services/inpatient.ts` | V8.2.2, V8.3.1 | ATHZ-02, ATHZ-04 | Fixed, retested |
| SEC-02 | High | Care-team change: `addCareTeamMember`, `inpatient.ts` | V8.2.2, V8.3.1 | ATHZ-03 | Fixed, retested |
| SEC-03 | Medium | Admission detail page and patient banner: `getAdmissionDetail`, `getPatientBanner` | V8.2.2 | ATHZ-04 | Fixed, retested |
| SEC-04 | Medium | TOTP sign-in and enrolment: `src/app/actions/auth.ts` | V6.5.1 | ATHN-04 | Fixed, retested |
| SEC-05 | Medium | Password policy: `passwordSchema`, `src/server/services/security.ts` | V6.2.4, V6.2.5, V6.2.11, V6.1.2 | ATHN-07 | Fixed, retested |
| SEC-06 | Low | Session cookie name: `src/server/auth.ts` | V3.3.3 | SESS-02 | Fixed, retested |
| SEC-07 | Low | Appointment booking and confirmation: `src/server/services/outpatient.ts` | V2.2.1, V2.3.2 | BUSL-01 | Fixed, retested |
| SEC-08 | Low | Request boundary (search parameters and form fields) | V2.2.1, V16.5.1 | INPV-05, ERRH-01 | Fixed, retested |
| SEC-09 | Low | Response headers: `next.config.ts` | V3.4.8 (L3) | CONF-02 | Fixed, retested |

### SEC-01 — Any nurse could move any inpatient to another bed (High)
- **Component.** `transferBed` checked the `admission.transfer` permission but not the clinician's care scope.
- **Reproduction** (scripted):
  1. Sign in as the general-ward nurse.
  2. Call `transferAction` with the admission ID of an ICU patient (outside the nurse's wards) and a free ICU bed.
  3. The transfer succeeded and the patient's bed changed.
- **Impact.** Anyone holding the transfer permission could move patients they do not care for. A transfer changes where staff look for the patient and which ward nurses gain access, so this could misdirect care. Admission IDs show up in ward lists and links, so they are not secret.
- **Remediation.** Clinical staff must have chart access (`assertChartAccess`) to the patient before a transfer. Receptionists (bed management, no chart access) keep their hospital-wide role.
- **Retest evidence.**
  - *Unit:* `care-scope-mutations.test.ts`: the out-of-scope transfer is denied and audited; the in-scope control still works.
  - *Staging:* AZ-N4 now returns "You do not have permission"; 51/51 scope checks pass.
  - *Fix-sensitivity:* with the fix removed, the regression test fails.

### SEC-02 — A doctor could add themselves to any admission's care team and gain the full chart (High)
- **Component.** `addCareTeamMember` checked only the discharge permission. It accepted any staff member and did not check the caller's scope.
- **Reproduction** (scripted):
  1. Sign in as a doctor with "own patients" scope.
  2. Call `careTeamAction` to add their own staff ID to an ICU admission they had no part in.
  3. The chart, including allergies and notes, then opened for that doctor.
- **Impact.** Self-service privilege escalation to any inpatient's record. Care-team membership is exactly what grants "own patients" scope.
- **Remediation:**
  - the caller must already have chart access;
  - the admission must be active;
  - only active clinicians can be added.
- **Retest evidence.**
  - *Unit:* self-add denied; inactive or non-clinician members refused.
  - *Staging* (`careteam.mjs`): `careTeamAction` refused; the chart stays hidden before and after; 0 care-team rows created.
  - *Cleanup:* the row created by the original exploit was removed from the staging database.

### SEC-03 — Admission details and allergy banner shown outside care scope (Medium)
- **Component.** The `/staff/inpatients/[id]` page (admission reason and bed history) and the patient banner (name, MRN, allergies) were not filtered by scope.
- **Reproduction** (scripted). An out-of-scope doctor, or the general-ward nurse, opened the ICU patient's admission page. The admission number, the reason ("Chest pain — rule out acute coronary syndrome", synthetic) and the allergies were shown.
- **Impact.** Disclosure of clinical information to staff with no care relationship.
- **Remediation.** Both reads now apply the same scope filter as patient search (`searchScopeWhere`). Roles with hospital-wide search keep access.
- **Retest evidence.**
  - *Unit:* detail and banner scope case.
  - *Staging:* AZ-N9 and AZ-D15 show the admission marker absent; the in-scope control (AZ-D14) still renders.

### SEC-04 — A TOTP code could be replayed within its validity window (Medium)
- **Component.** The second-factor step accepted the same 6-digit code for another sign-in while the code was still valid.
- **Reproduction** (scripted). Sign in with password and TOTP. Then sign in again from a new client with the same password and the same code. Both succeeded.
- **Impact.** An observed or phished code (over-the-shoulder, a proxy, a shared screen) could be reused for about a minute alongside a stolen password. This defeats ASVS V6.5.1.
- **Remediation.** `src/server/mfa.ts` records each accepted code per user, as a truncated SHA-256 in the atomic throttle table, for 120 seconds:
  - a second use ends the new session and is audited as `totp_reused`;
  - enrolment confirmation applies the same rule.
- **Retest evidence.**
  - *Unit:* `auth-hardening.test.ts`, 3 tests: single use; separate users unaffected; 8 concurrent attempts with exactly 1 success.
  - *Staging:* MFA-4 shows first sign-in true, replay false.

### SEC-05 — Weak password policy: common and context passwords accepted; passphrases refused (Medium)
- **Component.** The policy required letters and a number. It did not check common or context-specific passwords.
- **Reproduction** (scripted). Changing to "Password123" or "riverbend2026" succeeded. A long letters-only passphrase was refused.
- **Impact.** Easily guessed passwords for accounts that hold medical records. The composition rule pushed users towards predictable patterns, contrary to ASVS V6.2.5.
- **Remediation.** New policy:
  - 10–128 characters, any characters;
  - refuse the 9,113 passwords of 10+ characters from the NCSC 100k common-password list (via SecLists, MIT licence; `src/server/common-passwords.ts`);
  - refuse passwords that are mostly a documented context word (`PASSWORD_CONTEXT_WORDS`: hospital, product and keyboard words).
- **Retest evidence.**
  - *Unit:* the `security.test.ts` password case: common and context passwords refused; letters-only passphrases, 64+ and 80 characters accepted.
  - *Staging:* PW-* observations match the new policy.
  - *Remaining:* the breached-password check (V6.2.12) is still open; see §6.

### SEC-06 — Session cookie used `__Secure-` instead of `__Host-` (Low)
- **Component.** Better Auth cookie configuration.
- **Impact.** A `__Secure-` cookie can carry a `Domain`, so a compromised sibling subdomain could plant or overwrite it (cookie tossing or session fixation). This is relevant if the hospital hosts other sites under the same parent domain.
- **Remediation.** In production the prefix is `__Host-tessera`, with `Secure`, `Path=/` and no `Domain`. Development keeps plain `tessera`. Existing sessions end once at deployment.
- **Retest evidence.**
  - *Staging:* SESS-COOKIE-1 shows `__Host-tessera.session_token=…; Path=/; Secure; HttpOnly; SameSite=lax`.
  - *Staging:* SESS-FIX-1, SESS-LOGOUT-1 and SESS-IDLE-1/2 pass with the new name.
  - *Browser:* Chromium sent the cookie and stayed signed in. JavaScript could not read it, and nothing was in local or session storage.
  - *Dev server* (http): signs in with `tessera.session_token`.

### SEC-07 — Confirmed appointments could be booked into the past (Low)
- **Component.** Desk booking (`bookAppointment`) and confirmation of a request (`confirmAppointment`) did not check the start time. Proposals already did.
- **Reproduction** (scripted). As reception, book a confirmed appointment for a 2020 date. It was accepted.
- **Impact.** Backdated confirmed appointments distort schedules, no-show figures and audit timelines.
- **Remediation.** Both operations refuse a start more than 5 minutes in the past.
- **Retest evidence.**
  - *Unit:* `workflow-integrity.test.ts`, 3 tests. With the check disabled, 2 fail.
  - *Staging:* WF-3 shows "refused: Choose a time that has not already passed."

### SEC-08 — NUL bytes in input reached PostgreSQL (Low)
- **Component.** Search parameters (for example `?q=`) and form fields were passed to queries with embedded `\u0000`. PostgreSQL rejects this with error 22021.
- **Reproduction** (automated fuzzing). `/staff/patients?q=%00` and similar list-page parameters produced 12 unhandled server errors in the staging log. The user saw only the generic error page.
- **Impact.** Unhandled exceptions, noisy error logs and a cheap way to trigger server errors. No data was disclosed: the log did not record parameter values, and the response was generic.
- **Remediation.** `src/server/clean-text.ts` removes NUL and other control characters, except tab and line breaks, in the two request entry points: `one()` for search parameters and `formToObject()` for form fields.
- **Retest evidence.**
  - *Unit:* `input-cleaning.test.ts`.
  - *Staging:* after the same fuzzing, the new server log contains 0 errors with code 22021, down from 12.

### SEC-09 — Cross-Origin-Opener-Policy missing (Low)
- **Component.** The header list in `next.config.ts`.
- **Impact.** Without COOP, a cross-origin window that opens the application keeps a `window.opener` reference. This allows tab-nabbing and some cross-window side channels. ASVS 5.0.0 requires COOP at Level 3.
- **Remediation.** `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-origin` on every response.
- **Retest evidence.**
  - *Unit:* `security-headers.test.ts`.
  - *Staging:* headers present on the proxied responses.
  - *Browser:* navigation, forms and the patient portal work, with no console errors.

## 5. Coverage by area

The ASVS requirement IDs listed are those exercised; the WSTG test IDs are in brackets.

### 5.1 Authentication and sessions
*Scripted (manual design): 25 checks, all pass, plus 4 policy observations.* Covers ASVS V6.1.2, V6.2.4, V6.2.5, V6.2.9, V6.2.11, V6.3.1, V6.3.8, V6.4.1, V6.5.1, V7.2.1, V7.2.4, V7.3.1, V7.4.1, V7.4.2, V7.5.1 and V3.3.1/V3.3.3 [ATHN-03, -04, -07, -09; IDNT-04; SESS-01, -02, -03, -06, -07].

| Test | Result |
|---|---|
| Login bypass | MFA required after the password; no staff session while MFA is pending; pages redirect to sign-in. |
| Account enumeration | Same message for unknown account, wrong password, disabled account and wrong portal. Median timings 73–84 ms. Identical reset response. |
| Brute force | Per-account limit after 8 failures from 9 different IPs; the correct password is also refused while throttled; per-IP spraying limited after 30. |
| MFA | Lockout after 8 wrong codes. TOTP single use (SEC-04). Backup code single use. No re-enrolment while enabled. Disabled MFA forces re-enrolment. |
| Invitation and reset tokens | Reset link delivered over SMTP with STARTTLS. Single use. Expired token refused. Weak password refused. All sessions revoked; old password dead. Invitation single use and expiry are covered by the unit suite. |
| Session fixation | A pre-set token is not adopted; a new token is issued at sign-in. |
| Logout | The old cookie no longer works (307 to sign-in). |
| Idle expiry | After 16 minutes idle: locked state; pages redirect to the lock screen; keep-alive and actions refused. Password unlock restores the session. |
| Disabled account | Live session ends at once; sign-in refused with the generic message. |
| Step-up | Role changes and MFA resets need re-authentication within 10 minutes (AZ-A2, AZ-A4). Sign-in counts as step-up for that window, by design. |

### 5.2 Authorization
*Scripted: 781 direct action calls; 51 page, API and scope checks; 1 escalation scenario.* Covers ASVS V8.2.1, V8.2.2, V8.2.3, V8.3.1, V8.3.2 [ATHZ-02, -03, -04].

- **Every server action.** 71 actions were called directly by 11 principals: anonymous, a patient and each of the 9 staff accounts. The result was compared with the permission matrix:
  - 0 unexpected outcomes;
  - anonymous succeeded on 0 of 71.
- **Cross-patient access.** Another patient's documents, invoices, visits and files returned 404.
- **Care scope:**
  - ward and ICU nurses, and doctors with "own patients" scope, were each refused out-of-scope charts, allergies, notes, admission details and transfers (SEC-01 and SEC-03 fixed);
  - inpatient lists and bed boards are scoped.
- **Administrator actions:**
  - an administrator cannot change their own roles, disable themselves, or grant ADMIN or reset MFA without step-up;
  - an administrator has no clinical or billing access.
- **Separation of duties.** A lab result cannot be released by the person who entered it.
- **Mass assignment.** Extra fields (`mrn`, `status`, `id`) were ignored on contact and demographics updates (ASVS V15.3.3).
- **Unpublished documents:**
  - drafts and withdrawn documents return 404 to the patient, including through the file API;
  - after publishing, the owner gets the file and another patient gets 404 (UP-18, UP-20, UP-21).
- **Exports and downloads.** The only file download is `/api/documents/[id]/file`. It refuses:
  - anonymous users (401);
  - out-of-scope staff and roles without chart access (404);
  - forged or traversal IDs (404).
  The application has no bulk export feature.

### 5.3 Input and request handling
*Scripted plus automated fuzzing: 24 checks, all pass.* Covers ASVS V1.2.1, V1.2.4, V2.2.1, V3.5.1, V3.5.3, V3.7.2, V4.1.1, V16.5.1 [INPV-01, -02, -04, -05, -17; SESS-05; CLNT-04, -07; ERRH-01, -02; CONF-06].

- **Stored XSS.** Payloads were stored in patient registration, notes, allergies and documents, and rendered HTML-escaped on 5 views. No raw markup and no `</script>` breakout.
- **Reflected XSS.** 200 requests across list-page parameters, all escaped.
- **SQL injection:**
  - 200 requests with metacharacters: no 5xx and no database error text;
  - a tautology search returned nothing;
  - the database was intact afterwards;
  - all queries go through Prisma with bound parameters, and the one raw query is now parameterised (`numbering.ts`).
- **CSRF:**
  - an action with a foreign `Origin` was rejected and changed nothing;
  - a cross-site HTML form post was rejected.
  A request with no `Origin` header is accepted, but browsers always send `Origin` on cross-site POSTs, and cookies are `SameSite=Lax`.
- **Open redirect.** 8 payloads in the post-unlock return path all stayed on `/staff`.
- **Path traversal and forced browsing.** 13 paths returned no file or source content.
- **Prototype pollution.** `__proto__` and `constructor` field names produced a generic error and no crash.
- **Host header.** A spoofed `Host` or `X-Forwarded-Host` did not change reset links.
- **Body size.** A 7 MB action body was refused (limit 6 MB).
- **Errors.** Malformed payloads and unknown action IDs gave generic errors with no stack traces.
- **Platform and CORS:**
  - no `X-Powered-By` header;
  - `TRACE` refused;
  - no permissive CORS.
- **SSRF.** Not applicable (manual review). The server's only outbound connections are to the configured `clamd` and SMTP hosts, and no request can choose a destination.
- **Parameter tampering.** Payment amounts of −100, 0, above the balance, `1e3` and `10.001` were refused. Voiding a paid invoice was refused.

### 5.4 Uploads and sensitive data
*Scripted: 23 upload and download checks, all pass.* Covers ASVS V5.2.1, V5.2.2, V5.3.1, V5.3.2, V5.4.1, V5.4.3, V14.2.1, V14.3.1, V14.3.2, V14.3.3, V13.4.2, V16.2.5 [BUSL-08, -09; ATHZ-01; INFO-05; CLNT-12; ATHN-06].

- **Content validation by magic bytes:**
  - refused: an EXE named `.pdf`, SVG with script, HTML declared as PDF, and an empty file with no text;
  - a PDF-header polyglot is stored as `application/pdf` and served as an attachment with `nosniff`, a sandbox CSP and `no-store`, so it cannot run as HTML.
- **Size.** 5 MB accepted; 5 MB + 1 byte refused.
- **Malicious filenames.** Traversal, HTML, header-injection, CRLF, right-to-left override, `CON` and 400-character names never reached a filesystem path or a response header:
  - stored files are named by a random 48-hex key;
  - display names are sanitised.
- **Quarantine and scanning:**
  - the EICAR file is flagged INFECTED, stays in quarantine, cannot be downloaded or published, and is audited with its signature;
  - clean files move to private storage.
- **Disclosure checks:**
  - the staging server log has no patient names, MRNs, phone numbers, e-mail addresses, clinical text or secrets;
  - errors are logged without parameter values;
  - no browser source maps are served;
  - none of the 22 client bundles contains environment variables, connection strings, demo accounts or the auth secret;
  - authenticated pages and APIs send `Cache-Control: no-store`;
  - no patient data appears in URLs. The only tokens in URLs are the e-mailed reset and invitation links, which are single-use and short-lived. Invitation tokens are stored as SHA-256 hashes; password-reset tokens are stored as issued (R-5);
  - browser local and session storage are empty.

### 5.5 Hospital workflow integrity
*Scripted against staging with real concurrency: 25 checks, all pass. Unit suite: 11 races plus 3 new tests.* Covers ASVS V2.3.1, V2.3.2, V2.3.3, V2.3.4, V15.4.2 [BUSL-01, -02, -04, -05, -06].

| Workflow | What was attempted | Result |
|---|---|---|
| Concurrent bookings | 8 parallel bookings of one clinician slot | Exactly 1 succeeds (exclusion constraint) |
| Booking retries | 6 parallel retries with one idempotency key | 1 appointment |
| Backdated booking | Booking in the past | Refused after the SEC-07 fix |
| Bed assignment | 2 parallel admissions into one free bed | Exactly 1 succeeds |
| Duplicate admission | Second active admission for one patient | Refused |
| Transfers | 2 parallel transfers into one free bed | Exactly 1 succeeds; each admission keeps exactly one bed |
| Dispensing race | 6 parallel full dispenses of one prescription | Dispensed once; stock reduced once |
| Over-dispensing | Dispensing beyond the prescribed quantity | Refused |
| Stock floor | 4 parallel dispenses of 5 from a 5-unit batch | 1 succeeds; stock never negative |
| Stock adjustment | Adjustment below zero | Refused |
| Cancelled prescription | Dispensing it | Refused |
| Payment retries | 6 parallel full payments with different keys | 1 accepted; never overpaid |
| Payment idempotency | 5 parallel retries with one key | 1 payment |
| Reversals | 4 parallel reversals of one payment | Reversed once; balance restored once |
| Invoice corrections | Voiding an invoiced charge; reusing it on a second invoice | Both refused |
| Lab step bypass | Release with no result; result before collection; cancel after collection | All refused |
| Released results | Correcting a released result | Needs a reason; earlier versions kept |
| Finalized notes | Editing through the draft action; finalising twice | Both refused; content unchanged |
| Discharge | Without a final discharge summary; by a nurse | Both refused |
| Visits | Completing without a final note | Refused |

### 5.6 Dependencies and configuration
Covers ASVS V15.1.1, V15.2.1, V13.3.1, V13.4.2, V3.4.1, V3.4.3–V3.4.8, V4.1.3, V16.4.2, V12.2.1 [CONF-02, -04, -06, -07; CRYP-01].

- **Dependency audit** (*automated*). `npm audit` over 714 packages found 3 High advisories, all from one issue: GHSA-7589-6fvf-x4pw, a ReDoS in `effect`, reached through `prisma` → `@prisma/config`.
  - It is in the Prisma CLI used for migrations, not in the server bundle.
  - The only offered fix is a downgrade to prisma 6.12.0, which would undo the Prisma 7 adoption.
  - Accepted risk (§6).
  - `npm audit signatures`: 185 packages with verified registry signatures.
- **Secret scan** (*automated*). 2,221 files scanned with 10 patterns.
  - All 28 hits were triaged: placeholders in `.env.example` and the docs, synthetic test passwords, the local `.env` (git-ignored), and library constants in server-only build chunks (the jose PEM header template, Better Auth defaults).
  - No real secret is committed or bundled for the browser.
- **SAST** (*automated, then manual triage*). eslint-plugin-security over 191 source files, with 0 parse failures:
  - 61 object-injection and 29 non-literal-filesystem warnings: keys come from fixed unions, and paths from server-generated hex keys under configured folders;
  - 3 unsafe-regex warnings: linear patterns on short, length-capped input;
  - 1 non-literal-regexp and 1 non-literal-require warning: built from a currency table and a local script path.
  All triaged as false positives.
- **Startup configuration** (*scripted*). Production start is refused, and the port never opens, for:
  - an invalid `APP_ENV`;
  - a short `BETTER_AUTH_SECRET`;
  - an `http://` `BETTER_AUTH_URL`;
  - `DEMO_PASSWORD` being set.
- **Security headers** (*scripted*), on 8 representative responses:
  - HSTS (2 years, includeSubDomains);
  - a nonce-based CSP with no `unsafe-inline` scripts;
  - `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` and `Permissions-Policy`;
  - COOP and CORP (SEC-09);
  - `no-store`.
- **Proxy trust** (*scripted, partial*). With `TRUSTED_PROXY_HOPS=1`, the app takes the client IP from the last proxy-appended entry. The staging proxy overwrites the header by construction, so the real proxy's behaviour still has to be verified (DEPLOYMENT.md §2, step 4). A request sent straight to the application port with a forged header *did* choose its own IP; the tests used this deliberately to rotate IPs. Hence the deployment requirement in §6, R-3.
- **Audit integrity** (*scripted*). `UPDATE`, `DELETE` and `TRUNCATE` on `AuditEvent` were refused by triggers, even for the owning role. `DELETE` was refused on note versions, lab results, stock movements and payments, and no rows changed.
- **Database privileges** (*manual review only*). The grant matrix (`scripts/db-grants.mjs`) gives the runtime role no DDL, no `TRUNCATE`, and only `SELECT`/`INSERT` on history tables. It could not be applied here (§7).
- **HTTPS and backups.** TLS was verified only on the local proxy. Encrypted backup and restore were verified earlier on this workstation (see BACKUP.md), not on target infrastructure.

### 5.7 Automated dynamic scan and manual testing
- **Crawler and fuzzer** (*automated*). A custom crawler and fuzzer stood in for ZAP (§7). For each account it signed in (with MFA for staff), discovered links from the home page, and requested every page found. It then sent each page a reflection canary in 6 common parameters.

  | Account | Pages reached | Page templates |
  |---|---|---|
  | Administrator | 43 | 20 |
  | Receptionist | 29 | 13 |
  | Doctor | 22 | 10 |
  | General-ward nurse | 20 | 9 |
  | ICU nurse | 18 | 9 |
  | Laboratory lead | 8 | 4 |
  | Laboratory technician | 8 | 4 |
  | Pharmacist | 14 | 6 |
  | Cashier | 23 | 9 |
  | Patient A | 13 | 10 |
  | Patient B | 12 | 9 |

  - In total: 210 authenticated pages and 1,260 fuzzed requests.
  - 0 redirects to sign-in, so every crawl really was authenticated; every account was still signed in at the end.
  - 0 server errors, 0 raw reflections, 0 error-text leaks.
- **Manual testing.** The business rules in §5.2 and §5.5 were tested by hand-designed scenarios, because a generic scanner cannot judge them: care scope, separation of duties, workflow order, concurrency and idempotency.

### 5.8 Regression tests and final checks
- **New tests** (16):

  | File | Tests | Covers |
  |---|---|---|
  | `care-scope-mutations.test.ts` | 5 | SEC-01, -02, -03 |
  | `auth-hardening.test.ts` | 3 | SEC-04 |
  | `workflow-integrity.test.ts` | 3 | SEC-07 |
  | `input-cleaning.test.ts` | 3 | SEC-08 |
  | `security-headers.test.ts` | 2 | SEC-09 |

  The password-policy test in `security.test.ts` was rewritten for SEC-05.
- **Fix-sensitivity.** The SEC-01/02/03 and SEC-07 regression tests were run against the vulnerable code and failed, then passed with the fix restored.
- **Final results on the final source:**
  - `npm run lint`: clean;
  - `npm run typecheck`: clean;
  - `npm test`: 15 files, 118 passed, 4 skipped. The skipped 4 are the runtime-role tests, which need `TEST_RUNTIME_DATABASE_URL` (§7);
  - `npm run build`: succeeded;
  - every staging suite was rerun against that build.

## 6. Remaining issues and accepted risks

| # | Issue | Risk | Recommendation |
|---|---|---|---|
| R-1 | No breached-password check (ASVS V6.2.12, L2). The common-password list is local and static. | Medium | Add a k-anonymity check (for example the Pwned Passwords range API) at password set and change. This needs a decision on outbound calls (DEPLOYMENT.md §9). |
| R-2 | Personal context words (the user's own name or e-mail) are not checked, only the organisation's word list. | Low | Pass the account's name and e-mail parts into `passwordProblem`. |
| R-3 | A client that reaches the application port directly, bypassing the proxy, can choose the IP used for rate limits and audit, and can supply `X-Forwarded-Host`. | Medium if exposed | Deployment requirement, now in DEPLOYMENT.md §2: the port reachable only from the proxy; the proxy overwrites `X-Forwarded-For` and drops client `X-Forwarded-Host`. Per-account limits still apply. |
| R-4 | Prisma CLI dependency advisory GHSA-7589-6fvf-x4pw (ReDoS in `effect`). | Low (tooling only) | Accepted. It runs only during migrations, with trusted input. Upgrade when Prisma publishes a fixed `@prisma/config`. |
| R-5 | Password-reset tokens are stored in the database as issued (Better Auth `verification` table), not hashed. Invitation tokens are hashed. | Low | Someone with read access to the database could use an unexpired reset link (1-hour lifetime). Limit database read access, or hash the token before storage through a Better Auth hook. |

Two related deployment notes were also added to DEPLOYMENT.md:
- multi-instance deployments need one `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` at build time and on every instance;
- the `__Host-` change signs everyone out once.

## 7. Untested areas and reasons

| Area | Reason | What would close it |
|---|---|---|
| OWASP ZAP authenticated spider and active scan | Downloading and running the ZAP binaries was blocked by this workstation's agent permission policy. The partial download was deleted. | Allow ZAP (a permission rule), or run it in CI. Use one context per role with a script-based authentication flow that handles TOTP. Replaced here by the custom crawler and fuzzer (§5.7), which has no active-scan rule library. |
| gitleaks (history and entropy secret scan) | Blocked by the same policy. | Allow gitleaks, or run it in CI. The repository has no commits yet, so there is no history to scan today. Replaced here by the pattern scan (§5.6). |
| OSV-Scanner (cross-ecosystem advisories) | Blocked by the same policy. | Allow OSV-Scanner, or run it in CI. Replaced here by `npm audit`, which covers the npm advisory database only. |
| Runtime database role (least privilege) | The local PostgreSQL account lacks `CREATEROLE`, so `hims_app` could not be created and staging connected as the owner role. The grants were reviewed, not tested. | An administrator runs `npm run db:roles`, then `npm test` with `TEST_RUNTIME_DATABASE_URL` (DEPLOYMENT.md §4). |
| Real TLS, real reverse proxy, real SMTP relay, real ClamAV | Only local stand-ins exist: self-signed TLS, a capture SMTP server, an EICAR-only scanner. | The go-live checklist in DEPLOYMENT.md §8, run on the target hosts. |
| TLS configuration quality (protocols, ciphers, certificate chain) [CRYP-01, ASVS V12] | No target host. | Run testssl.sh or SSL Labs against the real host. |
| Encryption at rest, backup protection and restore on the target platform | No target platform. | DEPLOYMENT.md §3 and BACKUP.md restore drill. |
| Monitoring and alerting | No target platform. | DEPLOYMENT.md §7. |
| Real browser `__Host-` Set-Cookie acceptance | The browser check injected the cookie through Playwright, which bypasses the browser's prefix validation. Cookie attributes were checked on the HTTP response instead. | Sign in through the browser on the real HTTPS host and confirm the cookie in developer tools. |
| Denial of service and load | Out of scope for this assessment. | Load test against the target with agreed limits. |
| RightEase reference environment | No credentials were supplied, and it is not part of this application. | — |

## 8. Production readiness

**No control is verified for production**, because there is no production or target environment to test against. Every result in this report applies to the local staging build with synthetic data. Treat the system as suitable for synthetic or demo data only until all of the following are done:
- the DEPLOYMENT.md §8 checklist has been run on the real hosts;
- R-1 and R-3 are addressed;
- the §7 gaps are closed: ZAP, gitleaks and OSV-Scanner have been run, and the runtime database role has been tested.

## 9. Reproducing the dynamic tests

- The staging scripts and harness were run from a temporary working folder outside the repository. They are not part of the codebase, and that folder may be cleared.
- The regression tests in `tests/` are the durable record of every fix.
- To repeat the dynamic tests, rebuild a staging environment as described in §2 and re-implement the scenarios listed in §5. Each check ID (for example AZ-D15, WF-12, UP-11) names one scenario.
- During testing, the staging database `hims_stage` was modified (test admissions, prescriptions, invoices and documents). It contains synthetic data only and can be dropped.
