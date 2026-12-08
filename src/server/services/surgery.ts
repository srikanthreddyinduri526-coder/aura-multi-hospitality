import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { SurgeryStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { assertChartAccess, chartScopeWhere } from "../scope";
import { zonedLocalToUtc } from "@/lib/format";
import { getLocale } from "../settings";

const bool = z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")]).optional().transform((v) => v === true || v === "on" || v === "true");

/** Lists operating theatres, surgical cases, and eligible clinical staff for scheduling. */
export async function surgeryDashboard(actor: StaffActor, f: { status?: string }) {
  await authorize(actor, ["surgery.view", "surgery.manage", "anesthesia.manage"]);
  const status = enumParam(SurgeryStatus, f.status);
  const scope = chartScopeWhere(actor);
  const where = {
    ...(status ? { status } : f.status === "ALL" ? {} : { status: { in: ["SCHEDULED", "PRE_OP", "IN_SURGERY", "RECOVERY"] as SurgeryStatus[] } }),
    ...(scope ? { patient: scope } : {}),
  };

  const [theatres, cases, surgeons, anesthetists, patients, procedures] = await Promise.all([
    prisma.operatingTheatre.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
    prisma.surgicalCase.findMany({
      where,
      orderBy: [{ scheduledStart: "asc" }],
      take: 80,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        theatre: true,
        leadSurgeon: { select: { id: true, displayName: true } },
        anesthetist: { select: { id: true, displayName: true } },
        admission: { select: { id: true, number: true } },
        visit: { select: { id: true, number: true } },
      },
    }),
    prisma.staffProfile.findMany({
      where: { isClinician: true, roles: { hasSome: ["SURGEON", "DOCTOR", "MEDICAL_DIRECTOR", "DEPT_HEAD"] } },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, title: true },
    }),
    prisma.staffProfile.findMany({
      where: { isClinician: true, roles: { hasSome: ["ANESTHETIST", "DOCTOR"] } },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, title: true },
    }),
    prisma.patient.findMany({
      where: scope ?? undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { id: true, mrn: true, firstName: true, lastName: true },
    }),
    prisma.serviceItem.findMany({ where: { active: true, category: "PROCEDURE" }, orderBy: { name: "asc" } }),
  ]);

  return { theatres, cases, surgeons, anesthetists, patients, procedures };
}

export async function getSurgicalCase(actor: StaffActor, caseId: string) {
  await authorize(actor, ["surgery.view", "surgery.manage", "anesthesia.manage"], { entityType: "SurgicalCase", entityId: caseId });
  const c = await prisma.surgicalCase.findUnique({
    where: { id: caseId },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, bloodGroup: true } },
      theatre: true,
      leadSurgeon: { select: { id: true, displayName: true, title: true } },
      anesthetist: { select: { id: true, displayName: true, title: true } },
      admission: { select: { id: true, number: true } },
      visit: { select: { id: true, number: true } },
      serviceItem: true,
    },
  });
  if (!c) throw notFoundError("Surgical case");
  await assertChartAccess(actor, c.patientId, { auditAccess: true, reason: "surgery" });
  return c;
}

export const scheduleSurgeryInput = z.object({
  patientId: z.string().min(1),
  theatreId: z.string().min(1),
  procedureName: z.string().trim().min(3).max(200),
  specialty: z.string().trim().min(2).max(100),
  priority: z.enum(["ROUTINE", "URGENT", "EMERGENCY"]).default("ROUTINE"),
  leadSurgeonId: z.string().min(1),
  anesthetistId: z.string().optional(),
  scheduledStart: z.string().min(10),
  durationMinutes: z.coerce.number().int().min(15).max(720).default(90),
  serviceItemId: z.string().optional(),
  preOpNotes: z.string().trim().max(1000).optional(),
});

/** Schedules an OT surgical case against the patient's active admission or open visit (if present). */
export async function scheduleSurgery(actor: StaffActor, raw: unknown) {
  await authorize(actor, "surgery.manage");
  const input = scheduleSurgeryInput.parse(raw);
  await assertChartAccess(actor, input.patientId);
  const { timezone } = await getLocale();
  const start = zonedLocalToUtc(input.scheduledStart, timezone) ?? new Date(input.scheduledStart);
  if (isNaN(start.getTime())) throw validationError("Enter a valid date and time.", { scheduledStart: ["Invalid date"] });
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);

  const sc = await prisma.$transaction(async (tx) => {
    const [patient, theatre, leadSurgeon, anesthetist, activeAdm, openVisit] = await Promise.all([
      tx.patient.findUnique({ where: { id: input.patientId } }),
      tx.operatingTheatre.findUnique({ where: { id: input.theatreId } }),
      tx.staffProfile.findUnique({ where: { id: input.leadSurgeonId } }),
      input.anesthetistId ? tx.staffProfile.findUnique({ where: { id: input.anesthetistId } }) : null,
      tx.admission.findFirst({ where: { patientId: input.patientId, status: "ACTIVE" } }),
      tx.visit.findFirst({ where: { patientId: input.patientId, status: { in: ["WAITING", "IN_CONSULTATION"] } }, orderBy: { arrivedAt: "desc" } }),
    ]);
    if (!patient) throw notFoundError("Patient");
    if (!theatre || !theatre.active) throw notFoundError("Operating theatre");
    if (!leadSurgeon) throw notFoundError("Lead surgeon");
    if (input.anesthetistId && !anesthetist) throw notFoundError("Anesthetist");

    // Lock the theatre row for the transaction so concurrent requests cannot double-book it.
    await tx.$executeRaw`SELECT id FROM "OperatingTheatre" WHERE id = ${input.theatreId} FOR UPDATE`;

    const overlap = await tx.surgicalCase.findFirst({
      where: {
        theatreId: input.theatreId,
        status: { in: ["SCHEDULED", "PRE_OP", "IN_SURGERY"] },
        scheduledStart: { lt: end },
        scheduledEnd: { gt: start },
      },
    });
    if (overlap) throw stateError(`Operating theatre is already booked during that window (${overlap.number}).`);

    const created = await tx.surgicalCase.create({
      data: {
        number: await nextNumber(tx, "surgery_seq"),
        patientId: input.patientId,
        admissionId: activeAdm?.id ?? null,
        visitId: !activeAdm ? openVisit?.id ?? null : null,
        theatreId: input.theatreId,
        procedureName: input.procedureName,
        specialty: input.specialty,
        priority: input.priority,
        leadSurgeonId: input.leadSurgeonId,
        anesthetistId: input.anesthetistId || null,
        scheduledStart: start,
        scheduledEnd: end,
        serviceItemId: input.serviceItemId || null,
        preOpNotes: input.preOpNotes || null,
        createdById: actor.userId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "surgery.schedule", entityType: "SurgicalCase", entityId: created.id, patientId: input.patientId }, tx);
    return created;
  });
  return sc;
}

export const anesthesiaEvalInput = z.object({
  asaGrade: z.enum(["ASA I", "ASA II", "ASA III", "ASA IV", "ASA V", "ASA IE", "ASA IIE", "ASA IIIE"]),
  anesthesiaType: z.enum(["General Anesthesia", "Spinal Anesthesia", "Epidural", "Regional Block", "MAC / Sedation"]),
  anesthesiaNotes: z.string().trim().min(3).max(2000),
  whoChecklistDone: bool,
});

/** Records pre-anesthesia evaluation, ASA grade, and anesthesia record for a surgical case. */
export async function recordAnesthesiaEvaluation(actor: StaffActor, caseId: string, raw: unknown) {
  await authorize(actor, "anesthesia.manage", { entityType: "SurgicalCase", entityId: caseId });
  const c = await prisma.surgicalCase.findUnique({ where: { id: caseId } });
  if (!c) throw notFoundError("Surgical case");
  await assertChartAccess(actor, c.patientId);
  if (c.status === "CANCELLED") throw stateError("Cancelled cases cannot be updated.");
  const input = anesthesiaEvalInput.parse(raw);
  const updated = await prisma.surgicalCase.update({
    where: { id: caseId },
    data: {
      asaGrade: input.asaGrade,
      anesthesiaType: input.anesthesiaType,
      anesthesiaNotes: input.anesthesiaNotes,
      anesthetistId: c.anesthetistId ?? actor.staffId,
      whoChecklistDone: c.whoChecklistDone || input.whoChecklistDone,
    },
  });
  await audit({ actor: asAuditActor(actor), action: "anesthesia.evaluate", entityType: "SurgicalCase", entityId: caseId, patientId: c.patientId });
  return updated;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  SCHEDULED: ["PRE_OP", "CANCELLED"],
  PRE_OP: ["IN_SURGERY", "CANCELLED"],
  IN_SURGERY: ["RECOVERY", "COMPLETED"],
  RECOVERY: ["COMPLETED"],
};

export const transitionSurgeryInput = z.object({
  nextStatus: z.enum(["PRE_OP", "IN_SURGERY", "RECOVERY", "COMPLETED", "CANCELLED"]),
  whoChecklistDone: bool,
  operativeNotes: z.string().trim().max(4000).optional(),
  postOpOrders: z.string().trim().max(2000).optional(),
  cancelReason: z.string().trim().max(300).optional(),
});

/** Advances a surgical case through OT stages, updating theatre status and posting procedure charges on completion. */
export async function transitionSurgeryStatus(actor: StaffActor, caseId: string, raw: unknown) {
  await authorize(actor, ["surgery.manage", "anesthesia.manage"], { entityType: "SurgicalCase", entityId: caseId });
  const input = transitionSurgeryInput.parse(raw);
  const c = await prisma.surgicalCase.findUnique({ where: { id: caseId }, include: { serviceItem: true } });
  if (!c) throw notFoundError("Surgical case");
  await assertChartAccess(actor, c.patientId);
  if (!VALID_TRANSITIONS[c.status]?.includes(input.nextStatus)) {
    throw stateError(`Cannot move surgical case from ${c.status} to ${input.nextStatus}.`);
  }
  const checklistOk = c.whoChecklistDone || input.whoChecklistDone;
  if (input.nextStatus === "IN_SURGERY" && !checklistOk) {
    throw stateError("Confirm the WHO Surgical Safety Checklist before starting surgery.");
  }
  if (input.nextStatus === "CANCELLED" && (!input.cancelReason || input.cancelReason.length < 3)) {
    throw validationError("Enter a cancellation reason.", { cancelReason: ["Reason required"] });
  }

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.surgicalCase.updateMany({
      where: { id: caseId, status: c.status },
      data: {
        status: input.nextStatus,
        whoChecklistDone: checklistOk,
        actualStart: input.nextStatus === "IN_SURGERY" ? now : c.actualStart,
        actualEnd: input.nextStatus === "COMPLETED" ? now : c.actualEnd,
        operativeNotes: input.operativeNotes || c.operativeNotes,
        postOpOrders: input.postOpOrders || c.postOpOrders,
        cancelReason: input.nextStatus === "CANCELLED" ? input.cancelReason : c.cancelReason,
      },
    });
    if (updated.count === 0) throw stateError("Surgical case status changed concurrently. Refresh and try again.");
    if (input.nextStatus === "IN_SURGERY") {
      await tx.operatingTheatre.update({ where: { id: c.theatreId }, data: { status: "IN_USE" } });
    } else if (input.nextStatus === "RECOVERY" || input.nextStatus === "COMPLETED" || input.nextStatus === "CANCELLED") {
      await tx.operatingTheatre.update({ where: { id: c.theatreId }, data: { status: "AVAILABLE" } });
    }
    if (input.nextStatus === "COMPLETED" && c.serviceItem && (c.admissionId || c.visitId)) {
      await tx.charge.upsert({
        where: { sourceKey: `SURG:${c.id}` },
        create: {
          patientId: c.patientId,
          admissionId: c.admissionId,
          visitId: c.visitId,
          serviceItemId: c.serviceItem.id,
          category: "PROCEDURE",
          description: `${c.procedureName} (${c.number})`,
          quantity: 1,
          unitPriceMinor: c.serviceItem.priceMinor,
          amountMinor: c.serviceItem.priceMinor,
          sourceKey: `SURG:${c.id}`,
          createdById: actor.userId,
        },
        update: {},
      });
    }
    await audit({ actor: asAuditActor(actor), action: `surgery.${input.nextStatus.toLowerCase()}`, entityType: "SurgicalCase", entityId: caseId, patientId: c.patientId }, tx);
  });
}
