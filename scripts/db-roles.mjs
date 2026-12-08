/**
 * One-time database role setup (run by a database administrator).
 *
 * Creates the runtime login role used by the web app and, optionally, a separate
 * migration role, then applies the runtime grants from scripts/db-grants.mjs.
 *
 *   DB_ADMIN_URL          connection of a role with CREATEROLE (or a superuser)
 *   RUNTIME_DB_ROLE       default hims_app
 *   RUNTIME_DB_PASSWORD   password for the runtime role (required when creating it)
 *   MIGRATOR_DB_ROLE      optional: create this role as well (LOGIN, no CREATEROLE)
 *   MIGRATOR_DB_PASSWORD  its password
 *   MIGRATE_DATABASE_URL  connection of the table owner, used to apply grants
 *                         (falls back to DATABASE_URL); TEST_DATABASE_URL is
 *                         granted too when set.
 *
 * Passwords are read from the environment only, never from the command line, and
 * are never printed. In production, create the database owned by the migration
 * role (CREATE DATABASE hims OWNER hims_migrator) before running migrations.
 *
 *   node scripts/db-roles.mjs
 */
import pg from "pg";
import { loadEnv, dbName } from "./backup-lib.mjs";
import { applyGrants } from "./db-grants.mjs";

const ident = (s) => `"${s.replace(/"/g, '""')}"`;
const ROLE_RE = /^[a-z_][a-z0-9_]{0,62}$/;

async function ensureRole(admin, role, password, { runtime }) {
  if (!ROLE_RE.test(role)) throw new Error(`Invalid role name ${role}`);
  const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount > 0;
  const attrs = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS${runtime ? " NOINHERIT" : ""}`;
  if (!exists) {
    if (!password) throw new Error(`Set the password for ${role} in the environment before creating it.`);
    await admin.query(`CREATE ROLE ${ident(role)} ${attrs} PASSWORD ${admin.escapeLiteral(password)}`);
    console.log(`Created role ${role}.`);
  } else {
    await admin.query(`ALTER ROLE ${ident(role)} ${attrs}${password ? ` PASSWORD ${admin.escapeLiteral(password)}` : ""}`);
    console.log(`Role ${role} already exists; attributes${password ? " and password" : ""} updated.`);
  }
  // A runtime connection should never hold locks for long or run away.
  if (runtime) {
    await admin.query(`ALTER ROLE ${ident(role)} SET statement_timeout = '30s'`);
    await admin.query(`ALTER ROLE ${ident(role)} SET idle_in_transaction_session_timeout = '60s'`);
  }
}

async function main() {
  loadEnv();
  const adminUrl = process.env.DB_ADMIN_URL;
  if (!adminUrl) throw new Error("Set DB_ADMIN_URL to an administrator connection (CREATEROLE or superuser).");
  const runtimeRole = process.env.RUNTIME_DB_ROLE ?? "hims_app";
  const ownerUrls = [process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL, process.env.TEST_DATABASE_URL].filter(Boolean);
  if (!ownerUrls.length) throw new Error("Set MIGRATE_DATABASE_URL or DATABASE_URL.");

  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await ensureRole(admin, runtimeRole, process.env.RUNTIME_DB_PASSWORD, { runtime: true });
    if (process.env.MIGRATOR_DB_ROLE) await ensureRole(admin, process.env.MIGRATOR_DB_ROLE, process.env.MIGRATOR_DB_PASSWORD, { runtime: false });
    for (const url of ownerUrls) await admin.query(`GRANT CONNECT ON DATABASE ${ident(dbName(url))} TO ${ident(runtimeRole)}`);
  } finally {
    await admin.end();
  }

  for (const url of ownerUrls) {
    const owner = new pg.Client({ connectionString: url });
    await owner.connect();
    try {
      const r = await applyGrants(owner, runtimeRole);
      console.log(`Applied runtime grants on ${dbName(url)} (${r.tables} tables).`);
    } finally {
      await owner.end();
    }
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
