import "server-only";
import { assertChartAccess, searchScopeWhere } from "../scope";
import { z } from "zod";
import { prisma } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { conflictError, constraintName, forbiddenError, isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { hospitalDateKey, zonedLocalToUtc } from "@/lib/format";
import { PAGE_SIZE } from "./patients";

function bedConflict(err: unknown): never {
  const c = constraintName(err);
  if (c === "admission_one_active_per_patient") throw conflictError("This patient already has an active admission.");
  if (c === "bed_assignment_one_open_per_bed") throw conflictError("That bed was just taken by another admission. Choose another bed.");
  if (c === "bed_assignment_one_open_per_admission") throw conflictError("This admission was changed by someone else. Reload and try again.");
  throw err;
}

async function assertBedUsable(tx: Prisma.TransactionClient, bedId: string) {
  const bed = await tx.bed.findUnique({ where: { id: bedId }, include: { room: { include: { ward: true } } } });
  if (!bed) throw validationError("Choose a bed.", { bedId: ["Bed not found"] });
  if (bed.outOfService) throw validationError("That bed is out of service.", { bedId: ["Out of service"] });
  if (!bed.room.ward.active) throw validationError("That ward is closed.", { bedId: ["Ward closed"] });
  return bed;
}

export const admitInput = z.object({
  patientId: z.string().min(1, "Choose a patient"),
  departmentId: z.string().min(1, "Choose a department"),
  attendingId: z.string().min(1, "Choose the attending clinician"),
  bedId: z.string().min(1, "Choose a bed"),
  reason: z.string().trim().min(3, "Enter the reason for admission").max(500),
  source: z.enum(["DIRECT", "FROM_VISIT", "EMERGENCY"]).default("DIRECT"),
  visitId: z.string().optional(),
  idempotencyKey: z.string().min(8),
});

export async function admitPatient(actor: StaffActor, raw: unknown) {
  await authorize(actor, "admission.admit");
  const input = admitInput.parse(raw);
  const replay = await prisma.admission.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (replay) return replay;
  const attending = await prisma.staffProfile.findUnique({ where: { id: input.attendingId }, include: { user: true } });
  if (!attending || !attending.isClinician || !attending.roles.includes("DOCTOR") || attending.user.status !== "ACTIVE") {
    throw validationError("Choose an active attending clinician.", { attendingId: ["Not an active clinician"] });
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await assertBedUsable(tx, input.bedId);
      const admission = await tx.admission.create({
        data: {
          number: await nextNumber(tx, "admission_seq"),
          patientId: input.patientId,
          source: input.source,
          visitId: input.visitId || null,
          departmentId: input.departmentId,
          attendingId: attending.id,
          reason: input.reason,
          admittedById: actor.userId,
          idempotencyKey: input.idempotencyKey,
          careTeam: { create: { staffId: attending.id, role: "Attending" } },
        },
      });
      await tx.bedAssignment.create({
        data: { admissionId: admission.id, bedId: input.bedId, assignedById: actor.userId, reason: "Admission" },
      });
      await audit(
        {
          actor: asAuditActor(actor),
          action: "admission.admit",
          entityType: "Admission",
          entityId: admission.id,
          patientId: admission.patientId,
          details: { bedId: input.bedId, attendingId: attending.id },
        },
        tx,
      );
      return admission;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await prisma.admission.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return again;
      bedConflict(err);
    }
    throw err;
  }
}

export const transferInput = z.object({
  bedId: z.string().min(1, "Choose the new bed"),
  reason: z.string().trim().min(3, "Enter the reason for the transfer").max(300),
});

/** Ends the open bed assignment and opens the new one in a single transaction. */
export async function transferBed(actor: StaffActor, admissionId: string, raw: unknown) {
  await authorize(actor, "admission.transfer", { entityType: "Admission", entityId: admissionId });
  const input = transferInput.parse(raw);
  const admission = await prisma.admission.findUnique({
    where: { id: admissionId },
    include: { bedAssignments: { where: { endedAt: null } } },
  });
  if (!admission) throw notFoundError("Admission");
  // Ward staff move only patients within their care scope (e.g. their assigned
  // wards); front-desk staff (no chart access) manage beds hospital-wide.
  if (actor.perms.has("chart.view")) await assertChartAccess(actor, admission.patientId);
  if (admission.status !== "ACTIVE") throw stateError("Only active admissions can be transferred.");
  const current = admission.bedAssignments[0];
  if (current?.bedId === input.bedId) throw validationError("The patient is already in that bed.", { bedId: ["Same bed"] });
  try {
    await prisma.$transaction(async (tx) => {
      await assertBedUsable(tx, input.bedId);
      const now = new Date();
      const ended = await tx.bedAssignment.updateMany({
        where: { admissionId, endedAt: null, ...(current ? { id: current.id } : {}) },
        data: { endedAt: now, endedById: actor.userId },
      });
      if (current && ended.count === 0) throw stateError("This admission was changed by someone else. Reload and try again.");
      await tx.bedAssignment.create({
        data: { admissionId, bedId: input.bedId, assignedById: actor.userId, startedAt: now, reason: input.reason },
      });
      const stillActive = await tx.admission.count({ where: { id: admissionId, status: "ACTIVE" } });
      if (!stillActive) throw stateError("The patient was discharged while you were transferring.");
      await audit(
        {
          actor: asAuditActor(actor),
          action: "admission.transfer",
          entityType: "Admission",
          entityId: admissionId,
          patientId: admission.patientId,
          details: { fromBedId: current?.bedId ?? null, toBedId: input.bedId },
        },
        tx,
      );
    });
  } catch (err) {
    if (isUniqueViolation(err)) bedConflict(err);
    throw err;
  }
}

/**
 * Posts one room charge per calendar day (hospital timezone) for each day the
 * patient occupied a bed, priced by the ward occupied at the start of that day
 * (or the first ward of the admission day). Idempotent via sourceKey.
 */
export async function postRoomCharges(tx: Prisma.TransactionClient, actorUserId: string, admissionId: string, until = new Date()) {
  const { timezone } = await getLocale();
  const admission = await tx.admission.findUnique({
    where: { id: admissionId },
    include: {
      bedAssignments: {
        orderBy: { startedAt: "asc" },
        include: { bed: { include: { room: { include: { ward: { include: { dailyItem: true } } } } } } },
      },
    },
  });
  if (!admission) throw notFoundError("Admission");
  const end = admission.dischargedAt ?? until;
  const firstDay = hospitalDateKey(admission.admittedAt, timezone);
  const lastDay = hospitalDateKey(end, timezone);
  let created = 0;
  for (let day = firstDay; day <= lastDay; ) {
    const dayStart = zonedLocalToUtc(`${day}T00:00`, timezone)!;
    const dayEnd = new Date(dayStart.getTime() + 24 * 3600_000);
    const occupied = admission.bedAssignments.filter(
      (a) => a.startedAt < dayEnd && (a.endedAt ?? end) >= dayStart,
    );
    // ward in effect at the start of the day, else the first assignment that day
    const effective =
      occupied.find((a) => a.startedAt <= dayStart && (a.endedAt ?? end) > dayStart) ?? occupied[0];
    const item = effective?.bed.room.ward.dailyItem;
    if (item && item.active) {
      const res = await tx.charge.createMany({
        data: [
          {
            patientId: admission.patientId,
            admissionId,
            serviceItemId: item.id,
            category: "ROOM",
            description: `${item.name} — ${day}`,
            quantity: 1,
            unitPriceMinor: item.priceMinor,
            amountMinor: item.priceMinor,
            sourceKey: `ROOM:${admissionId}:${day}`,
            serviceDate: dayStart,
            createdById: actorUserId,
          },
        ],
        skipDuplicates: true,
      });
      created += res.count;
    }
    const next = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + 1));
    day = next.toISOString().slice(0, 10);
  }
  return created;
}

export async function postRoomChargesNow(actor: StaffActor, admissionId: string) {
  await authorize(actor, ["billing.charge", "admission.discharge"], { entityType: "Admission", entityId: admissionId });
  const created = await prisma.$transaction((tx) => postRoomCharges(tx, actor.userId, admissionId));
  const adm = await prisma.admission.findUniqueOrThrow({ where: { id: admissionId }, select: { patientId: true } });
  await audit({
    actor: asAuditActor(actor),
    action: "billing.post_room_charges",
    entityType: "Admission",
    entityId: admissionId,
    patientId: adm.patientId,
    details: { created },
  });
  return created;
}

export const dischargeInput = z.object({
  disposition: z.enum(["HOME", "TRANSFERRED_OUT", "AGAINST_ADVICE", "DECEASED"], { message: "Choose the discharge disposition" }),
  dischargedAt: z.string().optional(),
});

export async function dischargePatient(actor: StaffActor, admissionId: string, raw: unknown) {
  await authorize(actor, "admission.discharge", { entityType: "Admission", entityId: admissionId });
  const input = dischargeInput.parse(raw);
  const admission = await prisma.admission.findUnique({ where: { id: admissionId } });
  if (!admission) throw notFoundError("Admission");
  // Clinicians discharge only patients within their care scope; front-desk staff
  // (no chart access) complete administrative discharges.
  if (actor.perms.has("chart.view")) await assertChartAccess(actor, admission.patientId);
  if (admission.status !== "ACTIVE") throw stateError("This patient has already been discharged.");
  const { timezone } = await getLocale();
  const at = input.dischargedAt ? zonedLocalToUtc(input.dischargedAt, timezone) : new Date();
  if (!at || at < admission.admittedAt || at.getTime() > Date.now() + 5 * 60_000) {
    throw validationError("Discharge time must be between admission and now.", { dischargedAt: ["Invalid time"] });
  }
  if (input.disposition === "HOME" || input.disposition === "TRANSFERRED_OUT") {
    const summary = await prisma.clinicalNote.count({ where: { admissionId, type: "DISCHARGE_SUMMARY", status: "FINAL" } });
    if (!summary) throw stateError("A finalized discharge summary is required before discharge.");
  }
  await prisma.$transaction(async (tx) => {
    const n = await tx.admission.updateMany({
      where: { id: admissionId, status: "ACTIVE" },
      data: { status: "DISCHARGED", dischargedAt: at, dischargedById: actor.userId, dischargeDisposition: input.disposition },
    });
    if (n.count === 0) throw stateError("This patient has already been discharged.");
    // Release the bed.
    await tx.bedAssignment.updateMany({
      where: { admissionId, endedAt: null },
      data: { endedAt: at, endedById: actor.userId },
    });
    await postRoomCharges(tx, actor.userId, admissionId, at);
    await audit(
      {
        actor: asAuditActor(actor),
        action: "admission.discharge",
        entityType: "Admission",
        entityId: admissionId,
        patientId: admission.patientId,
        details: { disposition: input.disposition },
      },
      tx,
    );
  });
}

export async function addCareTeamMember(actor: StaffActor, admissionId: string, staffId: string, role: string) {
  await authorize(actor, ["admission.admit", "admission.discharge"], { entityType: "Admission", entityId: admissionId });
  const adm = await prisma.admission.findUnique({ where: { id: admissionId } });
  if (!adm) throw notFoundError("Admission");
  // Care-team membership grants chart access, so a clinician may change the team
  // only of a patient already within their care scope (no self-granted access).
  if (actor.perms.has("chart.view")) await assertChartAccess(actor, adm.patientId);
  if (adm.status !== "ACTIVE") throw stateError("Only active admissions can change care team.");
  const member = await prisma.staffProfile.findUnique({ where: { id: staffId }, select: { isClinician: true, user: { select: { status: true } } } });
  if (!member || !member.isClinician || member.user.status !== "ACTIVE") {
    throw validationError("Choose an active clinician.", { staffId: ["Not an active clinician"] });
  }
  await prisma.admissionCareTeam.upsert({
    where: { admissionId_staffId: { admissionId, staffId } },
    create: { admissionId, staffId, role: role.trim().slice(0, 60) || "Care team" },
    update: { role: role.trim().slice(0, 60) || "Care team" },
  });
  await audit({ actor: asAuditActor(actor), action: "admission.care_team", entityType: "Admission", entityId: admissionId, patientId: adm.patientId, details: { staffId } });
}

// ── Lists & board ──────────────────────────────────────────────────────────

export type AdmissionFilters = { status?: string; wardId?: string; attendingId?: string; q?: string; page?: number; mine?: boolean };

export async function listAdmissions(actor: StaffActor, f: AdmissionFilters) {
  await authorize(actor, ["bed.view", "chart.view"]);
  const and: Prisma.AdmissionWhereInput[] = [];
  and.push({ status: (f.status as "ACTIVE" | "DISCHARGED") || "ACTIVE" });
  if (f.wardId) and.push({ bedAssignments: { some: { endedAt: null, bed: { room: { wardId: f.wardId } } } } });
  if (f.attendingId) and.push({ attendingId: f.attendingId });
  if (f.q?.trim()) {
    const q = f.q.trim();
    and.push({
      OR: [
        { number: { contains: q, mode: "insensitive" } },
        { patient: { mrn: { contains: q, mode: "insensitive" } } },
        { patient: { firstName: { contains: q, mode: "insensitive" } } },
        { patient: { lastName: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  // Clinicians and nurses without front-desk rights see admissions in their care scope.
  if (!actor.perms.has("bed.view") || f.mine || (!actor.perms.has("admission.admit") && actor.careScope !== "HOSPITAL")) {
    const or: Prisma.AdmissionWhereInput[] = [
      { attendingId: actor.staffId },
      { careTeam: { some: { staffId: actor.staffId } } },
    ];
    if (actor.wardIds.length) or.push({ bedAssignments: { some: { endedAt: null, bed: { room: { wardId: { in: actor.wardIds } } } } } });
    if (actor.careScope === "DEPARTMENT" && actor.departmentId && !f.mine) or.push({ departmentId: actor.departmentId });
    and.push({ OR: or });
  }
  const page = Math.max(1, f.page ?? 1);
  const where = { AND: and };
  const [total, rows] = await Promise.all([
    prisma.admission.count({ where }),
    prisma.admission.findMany({
      where,
      orderBy: f.status === "DISCHARGED" ? { dischargedAt: "desc" } : { admittedAt: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        attending: { select: { displayName: true } },
        department: { select: { name: true } },
        bedAssignments: {
          where: f.status === "DISCHARGED" ? {} : { endedAt: null },
          orderBy: { startedAt: "desc" },
          take: 1,
          include: { bed: { include: { room: { include: { ward: true } } } } },
        },
      },
    }),
  ]);
  return { total, page, pageSize: PAGE_SIZE, rows };
}

export async function getBedBoard(actor: StaffActor, wardId?: string) {
  await authorize(actor, "bed.view");
  return prisma.ward.findMany({
    where: { active: true, ...(wardId ? { id: wardId } : {}) },
    orderBy: { name: "asc" },
    include: {
      dailyItem: { select: { name: true, priceMinor: true } },
      rooms: {
        orderBy: { name: "asc" },
        include: {
          beds: {
            orderBy: { label: "asc" },
            include: {
              assignments: {
                where: { endedAt: null },
                include: {
                  admission: {
                    select: {
                      id: true,
                      number: true,
                      admittedAt: true,
                      attending: { select: { displayName: true } },
                      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, sex: true, dateOfBirth: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
}

export async function availableBeds() {
  return prisma.bed.findMany({
    where: { outOfService: false, assignments: { none: { endedAt: null } }, room: { ward: { active: true } } },
    orderBy: [{ room: { ward: { name: "asc" } } }, { room: { name: "asc" } }, { label: "asc" }],
    include: { room: { include: { ward: { select: { name: true } } } } },
  });
}

export async function setBedService(actor: StaffActor, bedId: string, outOfService: boolean, reason?: string) {
  await authorize(actor, "admin.config", { entityType: "Bed", entityId: bedId });
  if (outOfService) {
    const occupied = await prisma.bedAssignment.count({ where: { bedId, endedAt: null } });
    if (occupied) throw stateError("An occupied bed cannot be taken out of service. Transfer the patient first.");
  }
  await prisma.bed.update({
    where: { id: bedId },
    data: { outOfService, outOfServiceReason: outOfService ? reason?.trim().slice(0, 200) || "Maintenance" : null },
  });
  await audit({ actor: asAuditActor(actor), action: outOfService ? "bed.out_of_service" : "bed.return_to_service", entityType: "Bed", entityId: bedId });
}

export async function getAdmissionDetail(actor: StaffActor, admissionId: string) {
  await authorize(actor, ["bed.view", "chart.view", "billing.view"], { entityType: "Admission", entityId: admissionId });
  // Same visibility as patient search: front desk, billing and administration see
  // every admission; clinicians only those of patients in their care scope.
  const scope = searchScopeWhere(actor);
  if (scope) {
    const owner = await prisma.admission.findUnique({ where: { id: admissionId }, select: { patientId: true } });
    if (!owner) throw notFoundError("Admission");
    const visible = await prisma.patient.count({ where: { id: owner.patientId, AND: [scope] } });
    if (!visible) throw forbiddenError();
  }
  const adm = await prisma.admission.findUnique({
    where: { id: admissionId },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true, phone: true } },
      attending: { select: { id: true, displayName: true } },
      department: { select: { name: true } },
      careTeam: { include: { staff: { select: { displayName: true, title: true } } } },
      bedAssignments: {
        orderBy: { startedAt: "asc" },
        include: { bed: { include: { room: { include: { ward: true } } } } },
      },
    },
  });
  if (!adm) throw notFoundError("Admission");
  const staffIds = [adm.admittedById, adm.dischargedById, ...adm.bedAssignments.flatMap((b) => [b.assignedById, b.endedById])].filter(
    (x): x is string => !!x,
  );
  const users = await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } });
  const names = Object.fromEntries(users.map((u) => [u.id, u.name]));
  return { adm, names };
}
