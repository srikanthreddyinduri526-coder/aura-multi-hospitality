import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig } from "vitest/config";

loadEnv({ quiet: true });
const testDb = process.env.TEST_DATABASE_URL;
// When a runtime role is configured, tests connect with it, exactly like the app.
const testRuntimeDb = process.env.TEST_RUNTIME_DATABASE_URL;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Server modules import "server-only" to keep them out of client bundles.
      "server-only": path.resolve(import.meta.dirname, "tests/support/empty.ts"),
    },
  },
  test: {
    environment: "node",
    // The experimental on-disk transform cache intermittently served a stale copy of
    // a test module ("Cannot read properties of undefined (reading 'config')").
    fsModuleCache: false,
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/support/global-setup.ts"],
    // Integration tests share one database; run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 300_000,
    env: {
      DATABASE_URL: testRuntimeDb ?? testDb ?? "",
      TEST_OWNER_DATABASE_URL: testDb ?? "",
      APP_ENV: "test",
      ALLOW_STAFF_WITHOUT_MFA: "true",
      STORAGE_DIR: path.resolve(import.meta.dirname, "storage/test"),
      QUARANTINE_DIR: path.resolve(import.meta.dirname, "storage/test-quarantine"),
      BETTER_AUTH_URL: "http://localhost:3000",
    },
  },
});
