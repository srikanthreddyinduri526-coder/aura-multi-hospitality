import "server-only";
import { assertChartAccess } from "../scope";
import { z } from "zod";
import { prisma } from "../db";
import { AppointmentStatus, VisitStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type PatientActor, type StaffActor } from "../actor";
import { audit } from "../audit";
import {
  conflictError,
  DomainError,
  isExclusionViolation,
  isUniqueViolation,
  notFoundError,
  stateError,
  validationError,
} from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { hospitalDateKey, zonedLocalToUtc, formatDateTime } from "@/lib/format";
import { PAGE_SIZE } from "./patients";

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a date and time");

/** Confirmed bookings must be for now or later (a few minutes' grace for a slot that is just starting). */
const BOOKING_GRACE_MS = 5 * 60_000;
function assertNotPast(start: Date) {
  if (start.getTime() < Date.now() - BOOKING_GRACE_MS) {
    throw validationError("Choose a time that has not already passed.", { start: ["Must not be in the past"] });
  }
}

async function toUtc(local: string): Promise<Date> {
  const { timezone } = await getLocale();
  const d = zonedLocalToUtc(local, timezone);
  if (!d) throw validationError("Invalid date/time");
  return d;
}

async function assertClinicianInDepartment(clinicianId: string, departmentId: string) {
  const c = await prisma.staffProfile.findUnique({
    where: { id: clinicianId },
    include: { user: { select: { status: true } } },
  });
  if (!c || !c.isClinician || !c.roles.includes("DOCTOR") || c.user.status !== "ACTIVE") {
    throw validationError("Choose an active clinician.", { clinicianId: ["Not an active clinician"] });
  }
  if (c.departmentId !== departmentId) {
    throw validationError("That clinician does not work in the selected department.", {
      clinicianId: ["Clinician is in a different department"],
    });
  }
  return c;
}

function overlapMessage(name: string, start: Date, tz: { timezone: string }) {
  return `${name} already has a confirmed appointment overlapping ${formatDateTime(start, { currency: "INR", currencyLocale: "en-IN", timezone: tz.timezone })}. Choose another time or clinician.`;
}

// ── Patient requests ────────────────────────────────────────────────────────

export const appointmentRequestInput = z.object({
  departmentId: z.string().min(1, "Choose a department"),
  preferredStart: localDateTime,
  reason: z.string().trim().min(3, "Tell us briefly why you need the visit").max(500),
  idempotencyKey: z.string().min(8).max(100),
});

export async function requestAppointment(actor: PatientActor, raw: unknown) {
  const input = appointmentRequestInput.parse(raw);
  const dept = await prisma.department.findUnique({ where: { id: input.departmentId } });
  if (!dept || !dept.active || !dept.acceptsAppointments) {
    throw validationError("That department does not take appointment requests.", { departmentId: ["Not available"] });
  }
  const preferredStart = await toUtc(input.preferredStart);
  if (preferredStart.getTime() < Date.now() + 30 * 60_000) {
    throw validationError("Choose a time at least 30 minutes from now.", { preferredStart: ["Must be in the future"] });
  }
  const existing = await prisma.appointment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.patientId !== actor.patientId) throw conflictError("Please reload the form and try again.");
    return existing;
  }
  try {
    const appt = await prisma.appointment.create({
      data: {
        patientId: actor.patientId,
        departmentId: dept.id,
        status: "REQUESTED",
        source: "PORTAL",
        reason: input.reason,
        preferredStart,
        idempotencyKey: input.idempotencyKey,
      },
    });
    await audit({
      actor: asAuditActor(actor),
      action: "appointment.request",
      entityType: "Appointment",
      entityId: appt.id,
      patientId: actor.patientId,
    });
    return appt;
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await prisma.appointment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again && again.patientId === actor.patientId) return again;
    }
    throw err;
  }
}

export async function acceptProposal(actor: PatientActor, appointmentId: string) {
  const appt = await prisma.appointment.findFirst({
    where: { id: appointmentId, patientId: actor.patientId },
    include: { department: true },
  });
  if (!appt) throw notFoundError("Appointment");
  if (appt.status !== "PROPOSED" || !appt.proposedStart || !appt.proposedEnd || !appt.proposedClinicianId) {
    throw stateError("There is no proposed time to accept for this appointment.");
  }
  try {
    const n = await prisma.appointment.updateMany({
      where: { id: appt.id, patientId: actor.patientId, status: "PROPOSED" },
      data: {
        status: "CONFIRMED",
        scheduledStart: appt.proposedStart,
        scheduledEnd: appt.proposedEnd,
        clinicianId: appt.proposedClinicianId,
        confirmedAt: new Date(),
        patientMessage: null,
      },
    });
    if (n.count === 0) throw stateError("This appointment changed. Please reload.");
  } catch (err) {
    if (isExclusionViolation(err)) {
      throw conflictError("That time has just been taken. Reception will propose another time.");
    }
    throw err;
  }
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.accept_proposal",
    entityType: "Appointment",
    entityId: appt.id,
    patientId: actor.patientId,
  });
}

const PATIENT_CANCELLABLE = ["REQUESTED", "PROPOSED", "CONFIRMED"] as const;

export async function cancelOwnAppointment(actor: PatientActor, appointmentId: string, reason: string) {
  const appt = await prisma.appointment.findFirst({ where: { id: appointmentId, patientId: actor.patientId } });
  if (!appt) throw notFoundError("Appointment");
  if (!(PATIENT_CANCELLABLE as readonly string[]).includes(appt.status)) {
    throw stateError("This appointment can no longer be cancelled online. Please call reception.");
  }
  if (appt.status === "CONFIRMED" && appt.scheduledStart && appt.scheduledStart.getTime() < Date.now() + 2 * 3600_000) {
    throw stateError("Appointments within the next 2 hours must be cancelled by calling reception.");
  }
  const n = await prisma.appointment.updateMany({
    where: { id: appt.id, patientId: actor.patientId, status: { in: [...PATIENT_CANCELLABLE] } },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelledByKind: "PATIENT",
      patientMessage: reason.trim().slice(0, 300) || "Cancelled by you",
    },
  });
  if (n.count === 0) throw stateError("This appointment changed. Please reload.");
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.cancel",
    entityType: "Appointment",
    entityId: appt.id,
    patientId: actor.patientId,
    details: { by: "patient" },
  });
}

// ── Staff scheduling ────────────────────────────────────────────────────────

export const scheduleInput = z.object({
  clinicianId: z.string().min(1, "Choose a clinician"),
  start: localDateTime,
  durationMinutes: z.coerce.number().int().min(5).max(240).default(15),
  message: z.string().trim().max(300).optional(),
});

export async function confirmAppointment(actor: StaffActor, appointmentId: string, raw: unknown) {
  await authorize(actor, "appointment.manage", { entityType: "Appointment", entityId: appointmentId });
  const input = scheduleInput.parse(raw);
  const appt = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt) throw notFoundError("Appointment");
  if (appt.status !== "REQUESTED" && appt.status !== "PROPOSED") {
    throw stateError(`Only requested appointments can be confirmed (current status: ${appt.status.toLowerCase()}).`);
  }
  const clinician = await assertClinicianInDepartment(input.clinicianId, appt.departmentId);
  const start = await toUtc(input.start);
  assertNotPast(start);
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);
  try {
    const n = await prisma.appointment.updateMany({
      where: { id: appt.id, status: { in: ["REQUESTED", "PROPOSED"] } },
      data: {
        status: "CONFIRMED",
        clinicianId: clinician.id,
        scheduledStart: start,
        scheduledEnd: end,
        proposedStart: null,
        proposedEnd: null,
        proposedClinicianId: null,
        confirmedAt: new Date(),
        confirmedById: actor.userId,
        patientMessage: input.message || null,
      },
    });
    if (n.count === 0) throw stateError("This appointment was changed by someone else. Reload and try again.");
  } catch (err) {
    if (isExclusionViolation(err)) throw conflictError(overlapMessage(clinician.displayName, start, await getLocale()));
    throw err;
  }
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.confirm",
    entityType: "Appointment",
    entityId: appt.id,
    patientId: appt.patientId,
    details: { clinicianId: clinician.id },
  });
}

export async function proposeAppointmentTime(actor: StaffActor, appointmentId: string, raw: unknown) {
  await authorize(actor, "appointment.manage", { entityType: "Appointment", entityId: appointmentId });
  const input = scheduleInput.parse(raw);
  const appt = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt) throw notFoundError("Appointment");
  if (appt.status !== "REQUESTED" && appt.status !== "PROPOSED") throw stateError("Only open requests can receive a proposal.");
  const clinician = await assertClinicianInDepartment(input.clinicianId, appt.departmentId);
  const start = await toUtc(input.start);
  if (start.getTime() < Date.now()) throw validationError("Propose a future time.", { start: ["Must be in the future"] });
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);
  // Warn early if the slot is already taken (the database re-checks on acceptance).
  const clash = await prisma.appointment.count({
    where: {
      clinicianId: clinician.id,
      status: { in: ["CONFIRMED", "CHECKED_IN"] },
      scheduledStart: { lt: end },
      scheduledEnd: { gt: start },
    },
  });
  if (clash) throw conflictError(overlapMessage(clinician.displayName, start, await getLocale()));
  const n = await prisma.appointment.updateMany({
    where: { id: appt.id, status: { in: ["REQUESTED", "PROPOSED"] } },
    data: {
      status: "PROPOSED",
      proposedStart: start,
      proposedEnd: end,
      proposedClinicianId: clinician.id,
      patientMessage: input.message || `We can see you with ${clinician.displayName} at the proposed time.`,
    },
  });
  if (n.count === 0) throw stateError("This appointment was changed by someone else. Reload and try again.");
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.propose",
    entityType: "Appointment",
    entityId: appt.id,
    patientId: appt.patientId,
  });
}

export async function declineAppointment(actor: StaffActor, appointmentId: string, reasonRaw: string) {
  await authorize(actor, "appointment.manage", { entityType: "Appointment", entityId: appointmentId });
  const reason = z.string().trim().min(5, "Give the patient a reason (at least 5 characters)").max(300).parse(reasonRaw);
  const appt = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt) throw notFoundError("Appointment");
  const n = await prisma.appointment.updateMany({
    where: { id: appointmentId, status: { in: ["REQUESTED", "PROPOSED"] } },
    data: { status: "DECLINED", patientMessage: reason },
  });
  if (n.count === 0) throw stateError("Only open requests can be declined.");
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.decline",
    entityType: "Appointment",
    entityId: appointmentId,
    patientId: appt.patientId,
  });
}

export async function cancelAppointmentByStaff(actor: StaffActor, appointmentId: string, reasonRaw: string) {
  await authorize(actor, "appointment.manage", { entityType: "Appointment", entityId: appointmentId });
  const reason = z.string().trim().min(5, "Give the patient a reason").max(300).parse(reasonRaw);
  const appt = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!appt) throw notFoundError("Appointment");
  const n = await prisma.appointment.updateMany({
    where: { id: appointmentId, status: { in: ["REQUESTED", "PROPOSED", "CONFIRMED"] } },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelledByKind: "STAFF", patientMessage: reason },
  });
  if (n.count === 0) throw stateError("This appointment can no longer be cancelled.");
  await audit({
    actor: asAuditActor(actor),
    action: "appointment.cancel",
    entityType: "Appointment",
    entityId: appointmentId,
    patientId: appt.patientId,
    details: { by: "staff" },
  });
}

export const bookInput = z.object({
  patientId: z.string().min(1, "Choose a patient"),
  departmentId: z.string().min(1, "Choose a department"),
  reason: z.string().trim().min(3, "Enter the reason").max(500),
  idempotencyKey: z.string().min(8),
}).and(scheduleInput);

/** Reception books a confirmed appointment directly (phone / desk booking). */
export async function bookAppointment(actor: StaffActor, raw: unknown) {
  await authorize(actor, "appointment.manage");
  const input = bookInput.parse(raw);
  const existing = await prisma.appointment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return existing;
  const clinician = await assertClinicianInDepartment(input.clinicianId, input.departmentId);
  const start = await toUtc(input.start);
  assertNotPast(start);
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);
  try {
    const appt = await prisma.appointment.create({
      data: {
        patientId: input.patientId,
        departmentId: input.departmentId,
        clinicianId: clinician.id,
        status: "CONFIRMED",
        source: "RECEPTION",
        reason: input.reason,
        preferredStart: start,
        scheduledStart: start,
        scheduledEnd: end,
        confirmedAt: new Date(),
        confirmedById: actor.userId,
        idempotencyKey: input.idempotencyKey,
      },
    });
    await audit({
      actor: asAuditActor(actor),
      action: "appointment.book",
      entityType: "Appointment",
      entityId: appt.id,
      patientId: appt.patientId,
    });
    return appt;
  } catch (err) {
    if (isExclusionViolation(err)) throw conflictError(overlapMessage(clinician.displayName, start, await getLocale()));
    if (isUniqueViolation(err)) {
      const again = await prisma.appointment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return again;
    }
    throw err;
  }
}

export type AppointmentFilters = {
  status?: string;
  departmentId?: string;
  clinicianId?: string;
  date?: string; // YYYY-MM-DD in hospital tz
  q?: string;
  page?: number;
  sort?: "time" | "requested" | "patient";
};

export async function listAppointments(actor: StaffActor, f: AppointmentFilters) {
  await authorize(actor, "appointment.manage");
  const { timezone } = await getLocale();
  const where: Prisma.AppointmentWhereInput = {};
  if (f.status === "OPEN") where.status = { in: ["REQUESTED", "PROPOSED"] };
  else if (enumParam(AppointmentStatus, f.status)) where.status = enumParam(AppointmentStatus, f.status);
  if (f.departmentId) where.departmentId = f.departmentId;
  if (f.clinicianId) where.clinicianId = f.clinicianId;
  if (f.date) {
    const start = zonedLocalToUtc(`${f.date}T00:00`, timezone);
    if (start) {
      const end = new Date(start.getTime() + 24 * 3600_000);
      where.OR = [
        { scheduledStart: { gte: start, lt: end } },
        { scheduledStart: null, preferredStart: { gte: start, lt: end } },
      ];
    }
  }
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.patient = {
      OR: [
        { mrn: { contains: q, mode: "insensitive" } },
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
      ],
    };
  }
  const page = Math.max(1, f.page ?? 1);
  const orderBy: Prisma.AppointmentOrderByWithRelationInput[] =
    f.sort === "requested"
      ? [{ createdAt: "asc" }]
      : f.sort === "patient"
        ? [{ patient: { lastName: "asc" } }]
        : [{ scheduledStart: { sort: "asc", nulls: "last" } }, { preferredStart: "asc" }];
  const [total, rows] = await Promise.all([
    prisma.appointment.count({ where }),
    prisma.appointment.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, phone: true, dateOfBirth: true, sex: true } },
        department: { select: { name: true } },
        clinician: { select: { displayName: true } },
        visit: { select: { id: true, number: true, status: true } },
      },
    }),
  ]);
  return { total, page, pageSize: PAGE_SIZE, rows, timezone };
}

export async function getAppointment(actor: StaffActor, id: string) {
  await authorize(actor, "appointment.manage", { entityType: "Appointment", entityId: id });
  const appt = await prisma.appointment.findUnique({
    where: { id },
    include: {
      patient: true,
      department: true,
      clinician: { select: { id: true, displayName: true } },
      visit: true,
    },
  });
  if (!appt) throw notFoundError("Appointment");
  const proposedClinician = appt.proposedClinicianId
    ? await prisma.staffProfile.findUnique({ where: { id: appt.proposedClinicianId }, select: { displayName: true } })
    : null;
  return { ...appt, proposedClinician };
}

// ── Visits / queue ─────────────────────────────────────────────────────────

async function nextQueueNumber(tx: Prisma.TransactionClient, departmentId: string, queueDate: Date) {
  // Serialise queue numbering per department/day.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${departmentId + queueDate.toISOString().slice(0, 10)}))`;
  const agg = await tx.visit.aggregate({ where: { departmentId, queueDate }, _max: { queueNumber: true } });
  return (agg._max.queueNumber ?? 0) + 1;
}

async function todayQueueDate(): Promise<Date> {
  const { timezone } = await getLocale();
  return new Date(hospitalDateKey(new Date(), timezone) + "T00:00:00Z");
}

async function addConsultationCharge(tx: Prisma.TransactionClient, actor: StaffActor, visit: { id: string; patientId: string; departmentId: string }) {
  const dept = await tx.department.findUnique({ where: { id: visit.departmentId }, include: { consultationItem: true } });
  const item = dept?.consultationItem;
  if (!item || !item.active) return;
  await tx.charge.create({
    data: {
      patientId: visit.patientId,
      visitId: visit.id,
      serviceItemId: item.id,
      category: item.category,
      description: item.name,
      quantity: 1,
      unitPriceMinor: item.priceMinor,
      amountMinor: item.priceMinor,
      sourceKey: `CONSULT:${visit.id}`,
      createdById: actor.userId,
    },
  });
}

export async function checkInAppointment(actor: StaffActor, appointmentId: string) {
  await authorize(actor, "visit.manage", { entityType: "Appointment", entityId: appointmentId });
  const appt = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: { visit: true } });
  if (!appt) throw notFoundError("Appointment");
  if (appt.visit) return appt.visit; // idempotent re-submit
  if (appt.status !== "CONFIRMED") throw stateError("Only confirmed appointments can be checked in.");
  const queueDate = await todayQueueDate();
  try {
    return await prisma.$transaction(async (tx) => {
      const n = await tx.appointment.updateMany({
        where: { id: appt.id, status: "CONFIRMED" },
        data: { status: "CHECKED_IN" },
      });
      if (n.count === 0) throw stateError("This appointment was already checked in.");
      const visit = await tx.visit.create({
        data: {
          number: await nextNumber(tx, "visit_seq"),
          patientId: appt.patientId,
          appointmentId: appt.id,
          type: "APPOINTMENT",
          departmentId: appt.departmentId,
          clinicianId: appt.clinicianId,
          reason: appt.reason,
          queueDate,
          queueNumber: await nextQueueNumber(tx, appt.departmentId, queueDate),
          checkedInById: actor.userId,
        },
      });
      await addConsultationCharge(tx, actor, visit);
      await audit(
        {
          actor: asAuditActor(actor),
          action: "visit.check_in",
          entityType: "Visit",
          entityId: visit.id,
          patientId: visit.patientId,
          details: { appointmentId: appt.id },
        },
        tx,
      );
      return visit;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const v = await prisma.visit.findUnique({ where: { appointmentId: appt.id } });
      if (v) return v;
    }
    throw err;
  }
}

export const walkInInput = z.object({
  patientId: z.string().min(1, "Choose a patient"),
  departmentId: z.string().min(1, "Choose a department"),
  clinicianId: z.string().optional(),
  reason: z.string().trim().min(3, "Enter the reason for the visit").max(500),
  priority: z.enum(["ROUTINE", "URGENT", "EMERGENCY"]).default("ROUTINE"),
  idempotencyKey: z.string().min(8),
});

export async function registerWalkIn(actor: StaffActor, raw: unknown) {
  await authorize(actor, "visit.manage");
  const input = walkInInput.parse(raw);
  const existing = await prisma.visit.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return existing;
  const patient = await prisma.patient.findUnique({ where: { id: input.patientId } });
  if (!patient) throw notFoundError("Patient");
  const open = await prisma.visit.findFirst({
    where: { patientId: patient.id, status: { in: ["WAITING", "IN_CONSULTATION"] } },
  });
  if (open) throw stateError(`This patient is already in the queue (${open.number}).`);
  if (input.clinicianId) await assertClinicianInDepartment(input.clinicianId, input.departmentId);
  const queueDate = await todayQueueDate();
  try {
    return await prisma.$transaction(async (tx) => {
      const visit = await tx.visit.create({
        data: {
          number: await nextNumber(tx, "visit_seq"),
          patientId: patient.id,
          type: "WALK_IN",
          departmentId: input.departmentId,
          clinicianId: input.clinicianId || null,
          reason: input.reason,
          priority: input.priority,
          queueDate,
          queueNumber: await nextQueueNumber(tx, input.departmentId, queueDate),
          checkedInById: actor.userId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await addConsultationCharge(tx, actor, visit);
      await audit(
        { actor: asAuditActor(actor), action: "visit.walk_in", entityType: "Visit", entityId: visit.id, patientId: patient.id },
        tx,
      );
      return visit;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const v = await prisma.visit.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (v) return v;
    }
    throw err;
  }
}

export async function assignVisitClinician(actor: StaffActor, visitId: string, clinicianId: string) {
  await authorize(actor, "visit.manage", { entityType: "Visit", entityId: visitId });
  const visit = await prisma.visit.findUnique({ where: { id: visitId } });
  if (!visit) throw notFoundError("Visit");
  if (visit.status !== "WAITING") throw stateError("Only waiting patients can be reassigned.");
  await assertClinicianInDepartment(clinicianId, visit.departmentId);
  await prisma.visit.update({ where: { id: visitId }, data: { clinicianId } });
  await audit({
    actor: asAuditActor(actor),
    action: "visit.assign_clinician",
    entityType: "Visit",
    entityId: visitId,
    patientId: visit.patientId,
    details: { clinicianId },
  });
}

export async function cancelVisit(actor: StaffActor, visitId: string, reason: string) {
  await authorize(actor, "visit.manage", { entityType: "Visit", entityId: visitId });
  const visit = await prisma.visit.findUnique({ where: { id: visitId } });
  if (!visit) throw notFoundError("Visit");
  await prisma.$transaction(async (tx) => {
    const n = await tx.visit.updateMany({ where: { id: visitId, status: "WAITING" }, data: { status: "CANCELLED", completedAt: new Date() } });
    if (n.count === 0) throw stateError("Only waiting visits can be cancelled.");
    await tx.charge.updateMany({
      where: { visitId, status: "PENDING", sourceKey: `CONSULT:${visitId}` },
      data: { status: "VOID", voidedAt: new Date(), voidedById: actor.userId, voidReason: "Visit cancelled" },
    });
    await audit(
      { actor: asAuditActor(actor), action: "visit.cancel", entityType: "Visit", entityId: visitId, patientId: visit.patientId, details: { reasonLength: reason.length } },
      tx,
    );
  });
}

export type QueueFilters = { departmentId?: string; clinicianId?: string; status?: string; q?: string; mine?: boolean };

export async function listQueue(actor: StaffActor, f: QueueFilters) {
  await authorize(actor, ["visit.manage", "chart.view"]);
  const queueDate = await todayQueueDate();
  const where: Prisma.VisitWhereInput = {
    OR: [{ queueDate }, { status: { in: ["WAITING", "IN_CONSULTATION"] } }],
  };
  const and: Prisma.VisitWhereInput[] = [];
  if (f.departmentId) and.push({ departmentId: f.departmentId });
  if (f.clinicianId) and.push({ clinicianId: f.clinicianId });
  const visitStatus = enumParam(VisitStatus, f.status);
  if (visitStatus) and.push({ status: visitStatus });
  if (f.q?.trim()) {
    const q = f.q.trim();
    and.push({
      patient: {
        OR: [
          { mrn: { contains: q, mode: "insensitive" } },
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
        ],
      },
    });
  }
  // Clinicians without front-desk rights only see their own / scoped queue.
  if (!actor.perms.has("visit.manage") || f.mine) {
    if (actor.careScope === "HOSPITAL" && !f.mine) {
      // whole hospital
    } else if (actor.careScope === "DEPARTMENT" && actor.departmentId && !f.mine) {
      and.push({ departmentId: actor.departmentId });
    } else {
      and.push({ clinicianId: actor.staffId });
    }
  }
  const rows = await prisma.visit.findMany({
    where: { ...where, AND: and },
    orderBy: [{ status: "asc" }, { priority: "desc" }, { arrivedAt: "asc" }],
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
      department: { select: { name: true } },
      clinician: { select: { id: true, displayName: true } },
      appointment: { select: { scheduledStart: true } },
      _count: { select: { labOrders: true, prescriptions: true } },
    },
    take: 200,
  });
  return rows;
}

// ── Doctor actions on visits ────────────────────────────────────────────────

export async function startConsultation(actor: StaffActor, visitId: string) {
  await authorize(actor, "note.write", { entityType: "Visit", entityId: visitId });
  const visit = await prisma.visit.findUnique({ where: { id: visitId } });
  if (!visit) throw notFoundError("Visit");
  await assertChartAccess(actor, visit.patientId);
  if (visit.clinicianId && visit.clinicianId !== actor.staffId && actor.careScope === "ASSIGNED") {
    throw new DomainError("FORBIDDEN", "This patient is assigned to another clinician.");
  }
  const n = await prisma.visit.updateMany({
    where: { id: visitId, status: "WAITING" },
    data: { status: "IN_CONSULTATION", startedAt: new Date(), clinicianId: visit.clinicianId ?? actor.staffId },
  });
  if (n.count === 0 && visit.status !== "IN_CONSULTATION") throw stateError("This visit is not waiting.");
  await audit({ actor: asAuditActor(actor), action: "visit.start", entityType: "Visit", entityId: visitId, patientId: visit.patientId });
  return { patientId: visit.patientId };
}

export async function completeVisit(actor: StaffActor, visitId: string) {
  await authorize(actor, "note.write", { entityType: "Visit", entityId: visitId });
  const visit = await prisma.visit.findUnique({ where: { id: visitId } });
  if (!visit) throw notFoundError("Visit");
  await assertChartAccess(actor, visit.patientId);
  if (visit.clinicianId !== actor.staffId && actor.careScope === "ASSIGNED") {
    throw new DomainError("FORBIDDEN", "Only the assigned clinician can complete this visit.");
  }
  const finalNotes = await prisma.clinicalNote.count({ where: { visitId, type: "CONSULTATION", status: "FINAL" } });
  if (!finalNotes) throw stateError("Finalize the consultation note before completing the visit.");
  await prisma.$transaction(async (tx) => {
    const n = await tx.visit.updateMany({
      where: { id: visitId, status: "IN_CONSULTATION" },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    if (n.count === 0) throw stateError("Start the consultation before completing it.");
    if (visit.appointmentId) {
      await tx.appointment.updateMany({ where: { id: visit.appointmentId, status: "CHECKED_IN" }, data: { status: "COMPLETED" } });
    }
    await audit({ actor: asAuditActor(actor), action: "visit.complete", entityType: "Visit", entityId: visitId, patientId: visit.patientId }, tx);
  });
}

export async function listClinicians(departmentId?: string) {
  return prisma.staffProfile.findMany({
    where: {
      isClinician: true,
      roles: { has: "DOCTOR" },
      user: { status: "ACTIVE" },
      ...(departmentId ? { departmentId } : {}),
    },
    orderBy: { displayName: "asc" },
    select: { id: true, displayName: true, departmentId: true, title: true },
  });
}

export async function listDepartments(opts: { appointmentsOnly?: boolean; clinicalOnly?: boolean } = {}) {
  return prisma.department.findMany({
    where: {
      active: true,
      ...(opts.appointmentsOnly ? { acceptsAppointments: true } : {}),
      ...(opts.clinicalOnly ? { kind: "CLINICAL" } : {}),
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true, kind: true, acceptsAppointments: true },
  });
}
