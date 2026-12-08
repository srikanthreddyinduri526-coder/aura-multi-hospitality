/**
 * Table-by-table privileges for the runtime database role.
 *
 * The migration role owns the schema and every table (it runs `prisma migrate
 * deploy`). The runtime role used by the web app gets only what the code needs:
 *   - no CREATE / ALTER / DROP (it owns nothing), no TRUNCATE, REFERENCES or TRIGGER;
 *   - append-only records (audit trail, note versions, lab results, stock
 *     movements, invoice lines …) are SELECT + INSERT only;
 *   - DELETE only where the app deletes rows (sessions, verification tokens,
 *     two-factor secrets on reset, rate-limit counters, ward assignments).
 * Database triggers still guard the append-only and immutable records against the
 * owner as well.
 *
 * Usage (run as the migration role / table owner after every migration):
 *   node scripts/db-grants.mjs                 # role from RUNTIME_DB_ROLE (default hims_app)
 *   node scripts/db-grants.mjs --check         # only verify the matrix covers every table
 * Connection: MIGRATE_DATABASE_URL, falling back to DATABASE_URL.
 */
import { pathToFileURL } from "node:url";
import pg from "pg";
import { loadEnv } from "./backup-lib.mjs";

const RI = "SELECT, INSERT";
const RIU = "SELECT, INSERT, UPDATE";
const RIUD = "SELECT, INSERT, UPDATE, DELETE";
const RID = "SELECT, INSERT, DELETE";

/** Every table in the schema must appear here; unknown tables fail the run. */
export const TABLE_GRANTS = {
  // Better Auth
  user: RIU,
  session: RIUD, // sign-out, revocation, idle lock
  account: RIU, // password change / reset
  verification: RIUD, // single-use reset tokens are deleted after use
  twoFactor: RIUD, // MFA reset by an administrator
  // security & configuration
  AuthThrottle: RIUD,
  AuditEvent: RI, // append-only
  DevOutbox: RI,
  HospitalSetting: RIU,
  StaffProfile: RIU,
  StaffWard: RID,
  StaffInvitation: RIU,
  PatientInvitation: RIU,
  PatientAccount: RI,
  Department: RIU,
  Ward: RIU,
  Room: RIU,
  Bed: RIU,
  ServiceItem: RIU,
  LabTest: RIU,
  Medicine: RIU,
  // patients & encounters
  Patient: RIU,
  DuplicateFlag: RIU,
  Allergy: RIU,
  Appointment: RIU,
  Visit: RIU,
  Admission: RIU,
  AdmissionCareTeam: RIU,
  BedAssignment: RIU,
  Vital: RI, // corrections are new entries
  ClinicalNote: RIU, // trigger blocks edits once finalized
  ClinicalNoteVersion: RI, // append-only
  PatientDocument: RIU,
  // laboratory
  LabOrder: RIU,
  LabResult: RI, // append-only (amendments are new rows)
  // pharmacy
  Prescription: RIU,
  PrescriptionItem: RIU,
  Dispense: RI,
  DispenseLine: RI,
  StockBatch: RIU,
  StockMovement: RI, // append-only ledger
  // billing
  Charge: RIU,
  Invoice: RIU, // trigger guards issued amounts
  InvoiceLine: RI, // append-only
  Payment: RIU, // trigger allows only the reversal fields to change
  // platform governance & hospital network
  AbdmConfig: RIU,
  DemoRequest: RIU,
  HospitalBranch: RIU,
  TariffPlan: RIU,
  TariffRate: RIU,
  // clinical governance & surgery / OT
  ClinicalReview: RIU,
  OperatingTheatre: RIU,
  SurgicalCase: RIU,
  // radiology
  RadiologyModality: RIU,
  RadiologyOrder: RIU,
  // materials & general inventory
  InventoryItem: RIU,
  InventoryMovement: RI, // append-only
  // procurement
  Vendor: RIU,
  PurchaseOrder: RIU,
  PurchaseOrderItem: RIU,
  // insurance & TPA
  InsurancePayer: RIU,
  InsuranceClaim: RIU,
  // finance & treasury
  LedgerAccount: RIU,
  JournalEntry: RI,
  JournalLine: RI, // append-only
  TreasuryInstrument: RIU,
  TreasuryTransaction: RI, // append-only
  // hr & payroll
  EmployeeRecord: RIU,
  ShiftRoster: RIU,
  AttendanceLog: RIU,
  PayrollRun: RIU,
  PayrollSlip: RIU,
  // Prisma's migration history: the app never reads it.
  _prisma_migrations: null,
};

const ident = (s) => `"${s.replace(/"/g, '""')}"`;

export async function applyGrants(client, role, { check = false } = {}) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`Invalid role name ${role}`);
  const { rows } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
  const tables = rows.map((r) => r.tablename);
  const unknown = tables.filter((t) => !(t in TABLE_GRANTS));
  const missing = Object.keys(TABLE_GRANTS).filter((t) => !tables.includes(t));
  if (unknown.length) throw new Error(`No runtime grant defined for table(s): ${unknown.join(", ")}. Add them to scripts/db-grants.mjs.`);
  if (missing.length) console.warn(`[grants] tables in the matrix but not in the database: ${missing.join(", ")}`);
  if (check) return { tables: tables.length };

  const sql = [
    "BEGIN",
    `REVOKE CREATE ON SCHEMA public FROM PUBLIC`,
    `REVOKE ALL ON SCHEMA public FROM ${ident(role)}`,
    `GRANT USAGE ON SCHEMA public TO ${ident(role)}`,
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${ident(role)}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${ident(role)}`,
  ];
  for (const t of tables) {
    const privs = TABLE_GRANTS[t];
    if (privs) sql.push(`GRANT ${privs} ON TABLE public.${ident(t)} TO ${ident(role)}`);
  }
  // nextval() for record numbers and identity columns; no setval.
  sql.push(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ident(role)}`);
  sql.push("COMMIT");
  for (const s of sql) await client.query(s);
  return { tables: tables.length };
}

async function main() {
  loadEnv();
  const check = process.argv.includes("--check");
  const url = process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error("Set MIGRATE_DATABASE_URL (or DATABASE_URL) to the migration role's connection.");
  const role = process.env.RUNTIME_DB_ROLE ?? "hims_app";
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const r = await applyGrants(client, role, { check });
    console.log(check ? `Grant matrix covers all ${r.tables} tables.` : `Granted runtime privileges on ${r.tables} tables to ${role}.`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
