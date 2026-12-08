import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type PatientActor, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { searchScopeWhere } from "../scope";
import { deliverMessage } from "../mailer";
import { baseUrl, isDevelopment } from "../env";

export const PAGE_SIZE = 20;

const phoneRe = /^[+0-9][0-9 ()-]{6,19}$/;

export const patientInput = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: z.string().trim().min(1, "Last name is required").max(80),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date of birth")
    .refine((s) => {
      const d = new Date(s + "T00:00:00Z");
      return !isNaN(d.getTime()) && d <= new Date() && d.getUTCFullYear() > 1900;
    }, "Date of birth must be a past date"),
  sex: z.enum(["FEMALE", "MALE", "OTHER", "UNKNOWN"], { message: "Select sex" }),
  phone: z.string().trim().regex(phoneRe, "Enter a valid phone number"),
  email: z.union([z.literal(""), z.email("Enter a valid e-mail")]).optional(),
  addressLine: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.union([z.literal(""), z.string().trim().regex(phoneRe, "Enter a valid phone number")]).optional(),
  bloodGroup: z.string().trim().max(5).optional(),
  abhaNumber: z.string().trim().max(24).optional(),
  abhaAddress: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().min(8).max(100).optional(),
});
export type PatientInput = z.infer<typeof patientInput>;

const blank = (s?: string) => (s && s.trim() ? s.trim() : null);
const digits = (s: string) => s.replace(/\D/g, "");

export type PatientSearchParams = {
  q?: string;
  page?: number;
  sort?: "name" | "mrn" | "recent";
};

export async function searchPatients(actor: StaffActor, params: PatientSearchParams) {
  await authorize(actor, ["patient.search", "chart.view"]);
  const q = params.q?.trim() ?? "";
  const where: Prisma.PatientWhereInput[] = [];
  const scope = searchScopeWhere(actor);
  if (scope) where.push(scope);
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 4);
    const d = digits(q);
    where.push({
      OR: [
        { mrn: { contains: q, mode: "insensitive" } },
        ...(d.length >= 4 ? [{ phone: { contains: d } }] : []),
        {
          AND: tokens.map((t) => ({
            OR: [
              { firstName: { contains: t, mode: "insensitive" as const } },
              { lastName: { contains: t, mode: "insensitive" as const } },
            ],
          })),
        },
      ],
    });
  }
  const page = Math.max(1, params.page ?? 1);
  const orderBy: Prisma.PatientOrderByWithRelationInput[] =
    params.sort === "mrn"
      ? [{ mrn: "asc" }]
      : params.sort === "recent"
        ? [{ createdAt: "desc" }]
        : [{ lastName: "asc" }, { firstName: "asc" }];
  const [total, rows] = await Promise.all([
    prisma.patient.count({ where: { AND: where } }),
    prisma.patient.findMany({
      where: { AND: where },
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        mrn: true,
        firstName: true,
        lastName: true,
        dateOfBirth: true,
        sex: true,
        phone: true,
        createdAt: true,
        admissions: { where: { status: "ACTIVE" }, select: { id: true, number: true } },
        visits: {
          where: { status: { in: ["WAITING", "IN_CONSULTATION"] } },
          select: { id: true, number: true, status: true },
        },
        account: { select: { id: true } },
      },
    }),
  ]);
  if (q) {
    await audit({
      actor: asAuditActor(actor),
      action: "patient.search",
      details: { results: total, queryLength: q.length },
    });
  }
  return { total, page, pageSize: PAGE_SIZE, rows };
}

async function findDuplicateCandidates(db: Prisma.TransactionClient, input: PatientInput, excludeId?: string) {
  const dob = new Date(input.dateOfBirth + "T00:00:00Z");
  const phoneDigits = digits(input.phone);
  const candidates = await db.patient.findMany({
    where: {
      id: excludeId ? { not: excludeId } : undefined,
      OR: [
        { dateOfBirth: dob, lastName: { equals: input.lastName, mode: "insensitive" } },
        { dateOfBirth: dob, firstName: { equals: input.firstName, mode: "insensitive" } },
        { phone: input.phone.trim(), firstName: { equals: input.firstName, mode: "insensitive" } },
        ...(phoneDigits.length >= 7 ? [{ phone: { contains: phoneDigits.slice(-7) }, dateOfBirth: dob }] : []),
      ],
    },
    select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, phone: true },
    take: 10,
  });
  return candidates.map((c) => {
    const reasons: string[] = [];
    if (c.dateOfBirth.getTime() === dob.getTime()) reasons.push("same date of birth");
    if (c.lastName.toLowerCase() === input.lastName.toLowerCase()) reasons.push("same last name");
    if (c.firstName.toLowerCase() === input.firstName.toLowerCase()) reasons.push("same first name");
    if (digits(c.phone).slice(-7) === phoneDigits.slice(-7)) reasons.push("same phone");
    return { ...c, reason: reasons.join(", ") };
  });
}

export async function registerPatient(actor: StaffActor, raw: unknown) {
  await authorize(actor, "patient.register");
  const input = patientInput.parse(raw);
  if (input.idempotencyKey) {
    const existing = await prisma.patient.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return { patient: existing, duplicates: 0, replayed: true };
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const mrn = await nextNumber(tx, "mrn_seq");
      const patient = await tx.patient.create({
        data: {
          mrn,
          firstName: input.firstName,
          lastName: input.lastName,
          dateOfBirth: new Date(input.dateOfBirth + "T00:00:00Z"),
          sex: input.sex,
          phone: input.phone.trim(),
          email: blank(input.email),
          addressLine: blank(input.addressLine),
          city: blank(input.city),
          emergencyContactName: blank(input.emergencyContactName),
          emergencyContactPhone: blank(input.emergencyContactPhone),
          bloodGroup: blank(input.bloodGroup),
          abhaNumber: blank(input.abhaNumber),
          abhaAddress: blank(input.abhaAddress),
          idempotencyKey: input.idempotencyKey ?? null,
          createdById: actor.userId,
        },
      });
      const dups = await findDuplicateCandidates(tx, input, patient.id);
      for (const d of dups) {
        await tx.duplicateFlag.create({ data: { patientId: patient.id, candidateId: d.id, reason: d.reason } });
      }
      await audit(
        {
          actor: asAuditActor(actor),
          action: "patient.register",
          entityType: "Patient",
          entityId: patient.id,
          patientId: patient.id,
          details: { mrn, duplicateFlags: dups.length },
        },
        tx,
      );
      return { patient, duplicates: dups.length, replayed: false };
    });
  } catch (err) {
    if (isUniqueViolation(err) && input.idempotencyKey) {
      const existing = await prisma.patient.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (existing) return { patient: existing, duplicates: 0, replayed: true };
    }
    throw err;
  }
}

/** Pre-registration check so reception can stop before creating a duplicate. */
export async function checkPossibleDuplicates(actor: StaffActor, raw: unknown) {
  await authorize(actor, "patient.register");
  const input = patientInput.parse(raw);
  return findDuplicateCandidates(prisma, input);
}

export async function updatePatientDemographics(actor: StaffActor, patientId: string, raw: unknown) {
  await authorize(actor, "patient.update", { entityType: "Patient", entityId: patientId, patientId });
  const input = patientInput.parse(raw);
  const before = await prisma.patient.findUnique({ where: { id: patientId } });
  if (!before) throw notFoundError("Patient");
  await prisma.patient.update({
    where: { id: patientId },
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      dateOfBirth: new Date(input.dateOfBirth + "T00:00:00Z"),
      sex: input.sex,
      phone: input.phone.trim(),
      email: blank(input.email),
      addressLine: blank(input.addressLine),
      city: blank(input.city),
      emergencyContactName: blank(input.emergencyContactName),
      emergencyContactPhone: blank(input.emergencyContactPhone),
      bloodGroup: blank(input.bloodGroup),
      abhaNumber: blank(input.abhaNumber),
      abhaAddress: blank(input.abhaAddress),
    },
  });
  const changed = (Object.keys(input) as (keyof PatientInput)[]).filter(
    (k) => k !== "idempotencyKey" && String((before as Record<string, unknown>)[k] ?? "") !== String(input[k] ?? ""),
  );
  await audit({
    actor: asAuditActor(actor),
    action: "patient.update",
    entityType: "Patient",
    entityId: patientId,
    patientId,
    details: { fields: changed },
  });
}

/** Identification header shown on every patient-specific screen. */
export async function getPatientBanner(actor: StaffActor, patientId: string) {
  // The banner carries identifiers (and allergies for clinicians), so it follows
  // the same visibility as patient search even when a page forgets to check.
  const scope = searchScopeWhere(actor);
  const p = await prisma.patient.findFirst({
    where: { id: patientId, ...(scope ? { AND: [scope] } : {}) },
    select: {
      id: true,
      mrn: true,
      firstName: true,
      lastName: true,
      dateOfBirth: true,
      sex: true,
      phone: true,
      allergies: actor.perms.has("chart.view")
        ? { where: { active: true }, select: { substance: true, severity: true } }
        : false,
      admissions: {
        where: { status: "ACTIVE" },
        select: {
          id: true,
          number: true,
          admittedAt: true,
          attending: { select: { displayName: true } },
          bedAssignments: {
            where: { endedAt: null },
            select: { bed: { select: { label: true, room: { select: { name: true, ward: { select: { name: true } } } } } } },
          },
        },
      },
      visits: {
        where: { status: { in: ["WAITING", "IN_CONSULTATION"] } },
        select: { id: true, number: true, status: true, arrivedAt: true, clinician: { select: { displayName: true } } },
        take: 1,
      },
    },
  });
  if (!p) throw notFoundError("Patient");
  return p;
}

export async function getPatientProfileForStaff(actor: StaffActor, patientId: string) {
  await authorize(actor, ["patient.search", "chart.view"], { entityType: "Patient", entityId: patientId, patientId });
  const scope = searchScopeWhere(actor);
  const p = await prisma.patient.findFirst({
    where: { id: patientId, ...(scope ? { AND: [scope] } : {}) },
    include: {
      account: { include: { user: { select: { email: true, status: true } } } },
      invitations: { orderBy: { createdAt: "desc" }, take: 3 },
      duplicateOf: { where: { status: "OPEN" }, include: { candidate: true } },
      duplicateWith: { where: { status: "OPEN" }, include: { patient: true } },
    },
  });
  if (!p) throw notFoundError("Patient");
  await audit({
    actor: asAuditActor(actor),
    action: "patient.view",
    entityType: "Patient",
    entityId: patientId,
    patientId,
  });
  return p;
}

// ── Duplicate review ────────────────────────────────────────────────────────

export async function listDuplicateFlags(actor: StaffActor) {
  await authorize(actor, "patient.duplicates");
  return prisma.duplicateFlag.findMany({
    where: { status: "OPEN" },
    orderBy: { createdAt: "desc" },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, createdAt: true } },
      candidate: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, phone: true, createdAt: true } },
    },
  });
}

export async function resolveDuplicateFlag(actor: StaffActor, flagId: string, decision: "NOT_DUPLICATE" | "CONFIRMED_DUPLICATE") {
  await authorize(actor, "patient.duplicates");
  const n = await prisma.duplicateFlag.updateMany({
    where: { id: flagId, status: "OPEN" },
    data: { status: decision, reviewedById: actor.userId, reviewedAt: new Date() },
  });
  if (n.count === 0) throw stateError("This flag was already reviewed.");
  const flag = await prisma.duplicateFlag.findUniqueOrThrow({ where: { id: flagId } });
  await audit({
    actor: asAuditActor(actor),
    action: "patient.duplicate_review",
    entityType: "DuplicateFlag",
    entityId: flagId,
    patientId: flag.patientId,
    details: { decision },
  });
}

// ── Patient portal invitations ─────────────────────────────────────────────

export const INVITE_TTL_HOURS = 72;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function invitePatientToPortal(actor: StaffActor, patientId: string, emailRaw: string) {
  await authorize(actor, "patient.invite", { entityType: "Patient", entityId: patientId, patientId });
  const email = z.email("Enter a valid e-mail").parse(emailRaw.trim().toLowerCase());
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, include: { account: true } });
  if (!patient) throw notFoundError("Patient");
  if (patient.account) throw stateError("This patient already has a portal account.");
  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) throw validationError("That e-mail is already used by another account.", { email: ["Already in use"] });
  const token = newToken();
  await prisma.$transaction(async (tx) => {
    // Any earlier unused invitation for this patient is revoked: only one link works.
    await tx.patientInvitation.updateMany({
      where: { patientId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const inv = await tx.patientInvitation.create({
      data: {
        patientId,
        email,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000),
        createdById: actor.userId,
      },
    });
    await audit(
      {
        actor: asAuditActor(actor),
        action: "patient.portal_invite",
        entityType: "PatientInvitation",
        entityId: inv.id,
        patientId,
      },
      tx,
    );
  });
  const link = `${baseUrl()}/invite/patient/${token}`;
  let delivered = false;
  try {
    await deliverMessage({
      to: email,
      subject: "Your patient portal invitation",
      body: `Use this single-use link within ${INVITE_TTL_HOURS} hours to create your patient portal account:\n${link}`,
      purpose: "patient_invite",
      ref: { entityType: "Patient", entityId: patientId },
    });
    delivered = true;
  } catch {
    delivered = false;
  }
  // The link is returned once so reception can hand it over in person when e-mail is unavailable.
  return { link: isDevelopment || !delivered ? link : null, delivered };
}

// ── Patient self-service profile (portal) ─────────────────────────────────

export const patientContactInput = z.object({
  phone: z.string().trim().regex(phoneRe, "Enter a valid phone number"),
  email: z.union([z.literal(""), z.email("Enter a valid e-mail")]).optional(),
  addressLine: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.union([z.literal(""), z.string().trim().regex(phoneRe, "Enter a valid phone number")]).optional(),
});

export async function updateOwnContact(actor: PatientActor, raw: unknown) {
  const input = patientContactInput.parse(raw);
  await prisma.patient.update({
    where: { id: actor.patientId },
    data: {
      phone: input.phone,
      email: blank(input.email),
      addressLine: blank(input.addressLine),
      city: blank(input.city),
      emergencyContactName: blank(input.emergencyContactName),
      emergencyContactPhone: blank(input.emergencyContactPhone),
    },
  });
  await audit({
    actor: asAuditActor(actor),
    action: "patient.self_update_contact",
    entityType: "Patient",
    entityId: actor.patientId,
    patientId: actor.patientId,
  });
}
