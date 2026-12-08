import { createHash, timingSafeEqual } from "node:crypto";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/server/db";
import { quarantineDir, storageDir } from "@/server/env";

/**
 * Liveness and readiness for monitoring. Without credentials it answers only
 * "ok" / "degraded" with 200 / 503. With `Authorization: Bearer <HEALTH_TOKEN>`
 * it adds the individual checks (no patient data, only counts).
 */
export async function GET(req: Request) {
  const checks: Record<string, string | number> = {};
  let healthy = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = "ok";
  } catch {
    checks.database = "unreachable";
    healthy = false;
  }
  for (const [name, dir] of [["storage", storageDir()], ["quarantine", quarantineDir()]] as const) {
    try {
      await access(path.resolve(dir), constants.W_OK);
      checks[name] = "ok";
    } catch {
      // the folders are created on first upload; a missing folder is reported, not fatal
      checks[name] = "missing or not writable";
    }
  }
  if (checks.database === "ok") {
    const [waiting, failed, infected] = await Promise.all([
      prisma.patientDocument.count({ where: { scanStatus: "PENDING", nextScanAt: { lt: new Date(Date.now() - 15 * 60_000) } } }),
      prisma.patientDocument.count({ where: { scanStatus: "FAILED" } }),
      prisma.patientDocument.count({ where: { scanStatus: "INFECTED", scannedAt: { gt: new Date(Date.now() - 24 * 3600_000) } } }),
    ]);
    checks.scansOverdue = waiting;
    checks.scansFailed = failed;
    checks.infectedLast24h = infected;
  }
  const status = healthy ? "ok" : "degraded";
  const token = process.env.HEALTH_TOKEN;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const authorised =
    !!token &&
    timingSafeEqual(
      createHash("sha256").update(given).digest(),
      createHash("sha256").update(token).digest(),
    );
  return Response.json(authorised ? { status, checks, time: new Date().toISOString() } : { status }, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
