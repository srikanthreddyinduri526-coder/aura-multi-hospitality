import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { notFoundError } from "../errors";

const bool = z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")]).optional().transform((v) => v === true || v === "on" || v === "true");

/** Loads ABDM facility configuration, demo onboarding requests, and platform governance metrics. */
export async function governanceOverview(actor: StaffActor) {
  await authorize(actor, "platform.governance");
  const [abdm, demoRequests, staffCount, patientCount, branchCount, auditCount] = await Promise.all([
    prisma.abdmConfig.findUnique({ where: { id: 1 } }),
    prisma.demoRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.staffProfile.count(),
    prisma.patient.count(),
    prisma.hospitalBranch.count({ where: { active: true } }),
    prisma.auditEvent.count(),
  ]);
  return { abdm, demoRequests, metrics: { staffCount, patientCount, branchCount, auditCount } };
}

export const abdmConfigInput = z.object({
  hfrId: z.string().trim().min(3, "Enter HFR Facility ID").max(40),
  hipId: z.string().trim().min(3, "Enter HIP ID").max(60),
  hiuId: z.string().trim().min(3, "Enter HIU ID").max(60),
  hprEnabled: bool,
  abhaVerificationEnabled: bool,
  sandboxMode: bool,
  consentExpiryHours: z.coerce.number().int().min(1).max(720),
});

/** Updates ABDM / HFR / HPR / ABHA platform configuration. */
export async function saveAbdmConfig(actor: StaffActor, raw: unknown) {
  await authorize(actor, "platform.governance");
  const input = abdmConfigInput.parse(raw);
  const cfg = await prisma.abdmConfig.upsert({
    where: { id: 1 },
    create: { id: 1, ...input, updatedById: actor.userId },
    update: { ...input, updatedById: actor.userId },
  });
  await audit({
    actor: asAuditActor(actor),
    action: "governance.abdm_update",
    entityType: "AbdmConfig",
    entityId: "1",
    details: { hfrId: cfg.hfrId, sandboxMode: cfg.sandboxMode },
  });
  return cfg;
}

export const demoRequestInput = z.object({
  hospitalName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(100),
  email: z.email("Enter a valid e-mail"),
  phone: z.string().trim().min(6).max(24),
  city: z.string().trim().max(80).optional(),
  bedCount: z.coerce.number().int().min(1).max(5000).default(50),
  modulesInterest: z.string().trim().max(300).optional(),
});

/** Logs a new hospital demo / tenant onboarding request. */
export async function createDemoRequest(actor: StaffActor, raw: unknown) {
  await authorize(actor, "platform.governance");
  const input = demoRequestInput.parse(raw);
  const req = await prisma.demoRequest.create({
    data: {
      hospitalName: input.hospitalName,
      contactName: input.contactName,
      email: input.email.toLowerCase(),
      phone: input.phone,
      city: input.city || null,
      bedCount: input.bedCount,
      modulesInterest: input.modulesInterest || null,
    },
  });
  await audit({ actor: asAuditActor(actor), action: "governance.demo_request_create", entityType: "DemoRequest", entityId: req.id });
  return req;
}

export const demoReviewInput = z.object({
  status: z.enum(["NEW", "CONTACTED", "APPROVED", "REJECTED"]),
  notes: z.string().trim().max(500).optional(),
});

/** Updates status and governance notes on a demo onboarding request. */
export async function reviewDemoRequest(actor: StaffActor, id: string, raw: unknown) {
  await authorize(actor, "platform.governance", { entityType: "DemoRequest", entityId: id });
  const existing = await prisma.demoRequest.findUnique({ where: { id } });
  if (!existing) throw notFoundError("Demo request");
  const input = demoReviewInput.parse(raw);
  const updated = await prisma.demoRequest.update({
    where: { id },
    data: {
      status: input.status,
      notes: input.notes || null,
      reviewedById: actor.userId,
      reviewedAt: new Date(),
    },
  });
  await audit({
    actor: asAuditActor(actor),
    action: "governance.demo_request_review",
    entityType: "DemoRequest",
    entityId: id,
    details: { status: input.status },
  });
  return updated;
}
