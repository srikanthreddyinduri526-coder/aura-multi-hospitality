import { execSync } from "node:child_process";
import { config as loadEnv } from "dotenv";
import pg from "pg";
import { applyGrants } from "../../scripts/db-grants.mjs";

/**
 * Rebuilds the dedicated test database: drops its schema, applies migrations and
 * loads the synthetic seed. Refuses to touch any database whose name does not end
 * in "_test", or the development database.
 */
export default async function setup() {
  if (process.env.VITEST_UNIT_ONLY === "1") return;
  loadEnv({ quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set (see .env.example).");
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test") || url === process.env.DATABASE_URL) {
    throw new Error(`Refusing to reset "${dbName}": the test database name must end in _test and differ from DATABASE_URL.`);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await client.end();
  const env = { ...process.env, DATABASE_URL: url, MIGRATE_DATABASE_URL: url, APP_ENV: "test" };
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "pipe" });

  // With TEST_RUNTIME_DATABASE_URL set, the whole suite runs as the restricted
  // runtime role (see vitest.config.mts); its grants are applied here as owner.
  const runtimeUrl = process.env.TEST_RUNTIME_DATABASE_URL;
  if (runtimeUrl) {
    const runtime = new URL(runtimeUrl);
    if (runtime.pathname !== new URL(url).pathname) throw new Error("TEST_RUNTIME_DATABASE_URL must point at the test database.");
    const owner = new pg.Client({ connectionString: url });
    await owner.connect();
    try {
      await applyGrants(owner, decodeURIComponent(runtime.username));
    } finally {
      await owner.end();
    }
  }
}
