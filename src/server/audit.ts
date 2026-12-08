import "server-only";
import { clientIpFromForwarded } from "@/lib/runtime-config";
import { proxyHops } from "./env";
import { prisma, type Tx } from "./db";
import type { Prisma } from "@/generated/prisma/client";

export type AuditActor = {
  userId: string;
  name: string;
  kind: "STAFF" | "PATIENT";
} | null;

export type AuditInput = {
  actor: AuditActor;
  action: string;
  entityType?: string;
  entityId?: string;
  patientId?: string;
  outcome?: "SUCCESS" | "DENIED" | "FAILURE";
  /** identifiers and codes only — never clinical content, passwords or tokens */
  details?: Record<string, string | number | boolean | null | string[]>;
};

async function requestIp(): Promise<string | null> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return clientIpFromForwarded(h.get("x-forwarded-for"), proxyHops()) ?? null;
  } catch {
    return null; // outside a request (tests, scripts)
  }
}

export async function audit(input: AuditInput, db: Tx = prisma): Promise<void> {
  await db.auditEvent.create({
    data: {
      actorUserId: input.actor?.userId ?? null,
      actorName: input.actor?.name ?? null,
      actorKind: input.actor?.kind ?? null,
      action: input.action,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      patientId: input.patientId ?? null,
      outcome: input.outcome ?? "SUCCESS",
      ip: await requestIp(),
      details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

/** Best-effort audit for denials and failures, which must never mask the original error. */
export async function auditSafe(input: AuditInput): Promise<void> {
  try {
    await audit(input);
  } catch (err) {
    console.error("[audit] failed to record event", input.action, (err as Error).message);
  }
}
