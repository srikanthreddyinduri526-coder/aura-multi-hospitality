/**
 * Scans quarantined uploads that are due (new uploads whose first attempt failed,
 * scheduled retries, and files stored before scanning was introduced).
 * Run it every few minutes from the scheduler of the hosting environment:
 *   npm run scan:pending
 * Exit code 0 = finished (results printed as JSON); 1 = configuration or database error.
 */
import "dotenv/config";
import { validateRuntimeConfig } from "../src/lib/runtime-config";

async function main() {
  const problems = validateRuntimeConfig(process.env);
  if (problems.length) {
    console.error("Invalid configuration:\n" + problems.map((p) => `  - ${p}`).join("\n"));
    process.exit(1);
  }
  const { scanPending } = await import("../src/server/services/documents");
  const { prisma } = await import("../src/server/db");
  const counts = await scanPending(Number(process.argv[2] ?? 200));
  console.log(JSON.stringify({ event: "scan.pending_run", ...counts }));
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
