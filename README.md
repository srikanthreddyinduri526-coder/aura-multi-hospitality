# Tessera HIS — Riverbend General Hospital

A hospital information system for a single hospital:

- **Staff portal** (`/staff`) for reception, doctors, ward nurses, the laboratory, pharmacy, cashiers and administrators.
- **Patient portal** (`/patient`) for patients linked through an in-person invitation.
- **Public entry page** (`/`) that leads to both.

All data shipped with the project is synthetic.

Stack: Next.js 16 (App Router, server actions), TypeScript, Tailwind CSS 4, PostgreSQL 16+, Prisma 7, Better Auth (with TOTP two-factor), Vitest.

## Quick start (development)

For a step-by-step guide for a demo on one Windows computer, see [DEMO-SETUP.md](DEMO-SETUP.md).

Prerequisites: Node.js 22+ (24 tested) and PostgreSQL 16+ (18 tested) with the client tools (`psql`, `pg_dump`, `pg_restore`, `createdb`) on `PATH` or in `PG_BIN`.

```bash
cp .env.example .env               # fill in the values first (see below)
npm install                        # also runs prisma generate, which needs DATABASE_URL
createdb hims_dev
createdb hims_test
npm run db:migrate                 # apply migrations to DATABASE_URL
npm run db:seed                    # synthetic demo data (only when APP_ENV is exactly development or test)
npm run dev                        # http://localhost:3000
```

`.env` values for development:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Development database, e.g. `postgresql://hims:…@localhost:5432/hims_dev` |
| `TEST_DATABASE_URL` | Separate database whose name ends in `_test`. The test suite drops and recreates its schema. |
| `BETTER_AUTH_SECRET` | 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). The app refuses to start in production without one. |
| `BETTER_AUTH_URL` | Public base URL, used in invitation and reset links. |
| `APP_ENV` | Exactly `development`, `test` or `production`. **Defaults to `production` when unset**, which disables demo features. Any other value stops the server at startup. |
| `ALLOW_STAFF_WITHOUT_MFA` | `true` lets staff skip MFA enrolment. Honoured only when `APP_ENV` is `development` or `test`. |
| `STORAGE_DIR` | Private folder for uploaded documents, outside `public/`. Default `./storage/private`. |
| `DEMO_PASSWORD` | Optional: password the seed gives every demo account. The seed prints it when it finishes. |

Development defaults need nothing else: mail goes to the outbox, uploads are checked by a stub scanner (it flags only the EICAR test file) and the staff idle lock is 15 minutes. `.env.example` lists every setting; production settings are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Demo accounts (development only)

The seed creates these accounts on the reserved `.test` domain. It refuses to run unless `APP_ENV` is exactly `development` or `test`, and none of the accounts exist unless you seed.

| Role | Sign in at `/staff` |
|---|---|
| Administrator | `admin@riverbend.test` |
| Receptionist | `reception@riverbend.test` |
| Doctors | `dr.mehta@`, `dr.iyer@`, `dr.rao@`, `dr.bose@`, `dr.fernandes@riverbend.test` |
| Ward nurse (General A/B, Paediatric) | `nurse@riverbend.test` |
| ICU nurse (ICU only) | `nurse.icu@riverbend.test` |
| Lab technologist / senior scientist | `lab@riverbend.test`, `lab.lead@riverbend.test` |
| Pharmacist | `pharmacy@riverbend.test` |
| Cashier | `cashier@riverbend.test` |

Patient portal (`/patient`): `anita.sharma@patient.test`, `vikram.singh@patient.test`, `farah.siddiqui@patient.test`.

In development, e-mails (invitations, password resets) are not sent (`MAIL_TRANSPORT=outbox`). They appear in the development outbox at `/dev/outbox`, which returns 404 outside development.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generates route types, then `tsc --noEmit` |
| `npm test` | Integration tests against `TEST_DATABASE_URL` (journeys, security, concurrency) |
| `npm run db:migrate` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:seed` / `db:reset` | Seed synthetic data / reset the development database and re-seed |
| `npm run backup` / `restore` | Encrypted backup and verified restore. See [docs/BACKUP.md](docs/BACKUP.md). |
| `npm run scan:pending` | Retry malware scans that are due; schedule every 5 minutes in production |
| `npm run db:roles` | One-time: create the restricted runtime database role (needs an administrator connection) |
| `npm run db:grants` | Re-apply runtime-role grants after each migration (`-- --check` only verifies the matrix) |

### Windows machines that block native binaries

Some managed Windows machines (Application Control / Smart App Control) block Next.js's native SWC compiler. `scripts/next.mjs` detects this and falls back to:
- the official WebAssembly compiler (`@next/swc-wasm-nodejs`), and
- the Webpack bundler (Turbopack requires the native compiler).

Builds are slower in that mode but otherwise identical. On machines where the native binary loads, the launcher changes nothing.

## What is where

```
prisma/schema.prisma      data model
prisma/migrations/        SQL migrations, including database-level guards:
                          exclusion constraint against clinician double-booking,
                          one active admission per patient / patient per bed,
                          append-only triggers (audit, results, note versions, stock, payments)
prisma/seed.ts            synthetic demo data
src/server/               server-only code: auth, actor + permissions, care scope,
                          audit, throttle, domain services (src/server/services/*)
src/app/staff/            staff portal (role-based navigation and worklists)
src/app/patient/          patient portal
src/proxy.ts              per-request CSP nonce
src/lib/runtime-config.ts startup configuration rules (APP_ENV, mail, scanner, proxy)
src/app/api/documents/    authenticated document download (no public file URLs)
src/app/api/health/       monitoring endpoint
tests/                    Vitest integration tests
scripts/                  launcher, backup, restore, database roles and grants, scan retry
docs/                     SECURITY.md, BACKUP.md, DEPLOYMENT.md, POLICY-DECISIONS.md
```

## Workflows

- **Front desk.** Registration gets a server-generated MRN, and possible duplicates are shown *before* saving, with an explicit "different person" confirmation. Reception can also:
  - review the duplicate worklist;
  - confirm, propose times for, or decline portal appointment requests (the database rejects overlapping bookings for a clinician);
  - check patients in, which creates the visit, the queue entry and the consultation charge;
  - register walk-ins with priority;
  - admit patients from the bed board.
- **Doctors.** Doctors work from a worklist (queue, inpatients, unsigned drafts, released results) and the patient chart, which is scoped to an encounter. From the chart they can:
  - write consultation, progress and discharge notes, kept as draft, then final, then amendment (with a reason and version history);
  - record allergies;
  - order lab tests;
  - prescribe (with an allergy warning);
  - complete visits;
  - prepare patient documents.
- **Laboratory.** Orders move through collect, process, enter result, then review and release. A second person must release each result. Released results can be corrected with a reason, and the history is kept.
- **Pharmacy.** Dispensing goes oldest-expiry batch first and never uses expired stock. The server refuses over-dispensing and overselling. The pharmacy also records stock receipts and adjustments with a movement ledger.
- **Inpatient.** The bed board leads to admission, then bed transfers (full bed history), nursing vitals and notes within assigned wards, and discharge. Discharging home requires a finalized discharge summary.
- **Billing.** Cashiers issue invoices from pending charges, with partial payments, receipts, and reversal or void with reasons. Idempotency keys prevent double submission.
- **Patient portal.** The portal offers:
  - the next appointment and appointment requests;
  - accepting a proposed time;
  - cancelling own appointments;
  - the current stay;
  - past visits and stays;
  - **published** documents only;
  - bills and receipts;
  - profile and contact details.
- **Administration.** Settings, departments, services and prices, wards and beds, the lab catalogue and medicines. Staff management covers:
  - invitations;
  - role and scope changes (re-authentication required; no self-escalation);
  - disabling accounts (which revokes their sessions);
  - resetting MFA;
  - a sessions view;
  - an audit log viewer.

Security controls and the work still needed before production use are in [docs/SECURITY.md](docs/SECURITY.md). Deployment configuration and go-live checks are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), and open hospital policy decisions are in [docs/POLICY-DECISIONS.md](docs/POLICY-DECISIONS.md).
