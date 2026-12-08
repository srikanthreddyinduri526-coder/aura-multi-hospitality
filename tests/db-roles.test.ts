import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyGrants, TABLE_GRANTS } from "../scripts/db-grants.mjs";

const ownerUrl = process.env.TEST_OWNER_DATABASE_URL!;
const runtimeUrl = process.env.TEST_RUNTIME_DATABASE_URL;

const APPEND_ONLY = [
  "AuditEvent",
  "ClinicalNoteVersion",
  "LabResult",
  "StockMovement",
  "InvoiceLine",
  "InventoryMovement",
  "JournalLine",
  "TreasuryTransaction",
];

describe("runtime grant matrix", () => {
  it("covers every table in the migrated schema", async () => {
    const owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect();
    try {
      await expect(applyGrants(owner, "hims_app", { check: true })).resolves.toBeTruthy();
    } finally {
      await owner.end();
    }
  });

  it("gives append-only records SELECT and INSERT only, and DELETE only where the app deletes", () => {
    for (const t of APPEND_ONLY) expect(TABLE_GRANTS[t as keyof typeof TABLE_GRANTS]).toBe("SELECT, INSERT");
    const deletable = Object.entries(TABLE_GRANTS).filter(([, p]) => p?.includes("DELETE")).map(([t]) => t).sort();
    expect(deletable).toEqual(["AuthThrottle", "StaffWard", "session", "twoFactor", "verification"].sort());
    for (const p of Object.values(TABLE_GRANTS)) expect(p ?? "").not.toMatch(/TRUNCATE|REFERENCES|TRIGGER|ALL/);
  });
});

describe.skipIf(!runtimeUrl)("runtime database role (TEST_RUNTIME_DATABASE_URL)", () => {
  let db: pg.Client;
  beforeAll(async () => {
    db = new pg.Client({ connectionString: runtimeUrl });
    await db.connect();
  });
  afterAll(() => db?.end());

  const denied = async (sql: string) => {
    const err = await db.query(sql).then(
      () => null,
      (e: { code?: string }) => e,
    );
    expect(err, sql).not.toBeNull();
    // 42501 insufficient_privilege, 42P01 for objects it may not even see
    expect(["42501", "42P01"]).toContain(err!.code);
  };

  it("connects as a role that owns nothing and is not a superuser", async () => {
    const { rows } = await db.query("SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su");
    expect(rows[0].su).toBe(false);
    const owned = await db.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user");
    expect(owned.rows[0].n).toBe(0);
  });

  it("cannot change the schema", async () => {
    await denied('CREATE TABLE public."Intruder" (id int)');
    await denied('ALTER TABLE "Patient" ADD COLUMN "x" int');
    await denied('DROP TABLE "DevOutbox"');
    await denied('CREATE INDEX "x_idx" ON "Patient" ("mrn")');
    await denied("ALTER TABLE \"AuditEvent\" DISABLE TRIGGER ALL");
  });

  it("cannot modify, delete or truncate protected audit and clinical history", async () => {
    await denied('UPDATE "AuditEvent" SET "action" = \'tampered\'');
    await denied('DELETE FROM "AuditEvent"');
    await denied('TRUNCATE "AuditEvent"');
    await denied('UPDATE "ClinicalNoteVersion" SET "createdAt" = now()');
    await denied('DELETE FROM "LabResult"');
    await denied('DELETE FROM "StockMovement"');
    await denied('DELETE FROM "InvoiceLine"');
    await denied('DELETE FROM "Patient"');
    await denied('DELETE FROM "_prisma_migrations"');
  });

  it("can append audit events and delete sessions, as sign-out and revocation require", async () => {
    await db.query(`INSERT INTO "AuditEvent" ("action", "outcome") VALUES ('test.runtime_role', 'SUCCESS')`);
    const user = await db.query(`SELECT id FROM "user" WHERE email = 'reception@riverbend.test'`);
    const id = `rt-${randomUUID()}`;
    await db.query(`INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId") VALUES ($1, now() + interval '1 hour', $2, now(), now(), $3)`, [id, randomUUID(), user.rows[0].id]);
    const del = await db.query(`DELETE FROM "session" WHERE id = $1`, [id]);
    expect(del.rowCount).toBe(1);
    const seq = await db.query("SELECT nextval('mrn_seq') AS n");
    expect(Number(seq.rows[0].n)).toBeGreaterThan(0);
  });
});
