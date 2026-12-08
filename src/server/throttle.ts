import "server-only";
import { clientIpFromForwarded } from "@/lib/runtime-config";
import { proxyHops } from "./env";
import { prisma } from "./db";
import { DomainError } from "./errors";

/**
 * Fixed-window rate limit stored in Postgres (works across server instances).
 * The upsert is a single atomic statement, so concurrent attempts are counted.
 */
export async function throttle(key: string, max: number, windowSeconds: number): Promise<void> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "AuthThrottle" ("key", "count", "windowStart")
    VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(secs => ${windowSeconds})
                     THEN 1 ELSE "AuthThrottle"."count" + 1 END,
      "windowStart" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(secs => ${windowSeconds})
                     THEN now() ELSE "AuthThrottle"."windowStart" END
    RETURNING "count"`;
  if ((rows[0]?.count ?? 0) > max) {
    throw new DomainError("RATE_LIMITED", "Too many attempts. Please wait a few minutes and try again.");
  }
}

export async function clientIp(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return clientIpFromForwarded(h.get("x-forwarded-for"), proxyHops()) ?? "local";
  } catch {
    return "local";
  }
}
