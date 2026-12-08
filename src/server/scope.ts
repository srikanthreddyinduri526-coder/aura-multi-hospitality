import "server-only";
import { prisma } from "./db";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "./actor";
import { audit, auditSafe } from "./audit";
import { forbiddenError, notFoundError } from "./errors";

/**
 * Care scope for clinical chart access.
 *  - HOSPITAL: every patient
 *  - DEPARTMENT: patients with a visit/admission in the clinician's department,
 *    in the clinician's wards, or assigned to them
 *  - ASSIGNED: patients assigned to the clinician (visit, confirmed appointment,
 *    attending, care team) or currently admitted to one of their wards
 * Returns null when no restriction applies.
 */
export function chartScopeWhere(actor: StaffActor): Prisma.PatientWhereInput | null {
  if (actor.careScope === "HOSPITAL") return null;
  const or: Prisma.PatientWhereInput[] = [
    { visits: { some: { clinicianId: actor.staffId } } },
    {
      appointments: {
        some: { clinicianId: actor.staffId, status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED"] } },
      },
    },
    { admissions: { some: { attendingId: actor.staffId } } },
    { admissions: { some: { careTeam: { some: { staffId: actor.staffId } } } } },
  ];
  if (actor.wardIds.length) {
    or.push({
      admissions: {
        some: {
          status: "ACTIVE",
          bedAssignments: { some: { endedAt: null, bed: { room: { wardId: { in: actor.wardIds } } } } },
        },
      },
    });
  }
  if (actor.careScope === "DEPARTMENT" && actor.departmentId) {
    or.push({ visits: { some: { departmentId: actor.departmentId } } });
    or.push({ admissions: { some: { departmentId: actor.departmentId } } });
  }
  return { OR: or };
}

export async function inChartScope(actor: StaffActor, patientId: string): Promise<boolean> {
  const scope = chartScopeWhere(actor);
  const n = await prisma.patient.count({ where: { id: patientId, ...(scope ? { AND: [scope] } : {}) } });
  return n > 0;
}

/**
 * Gate for any clinical content. Requires the explicit chart.view permission
 * AND care scope. Every successful open is audited as sensitive access.
 */
export async function assertChartAccess(
  actor: StaffActor,
  patientId: string,
  opts: { auditAccess?: boolean; reason?: string } = {},
): Promise<void> {
  await authorize(actor, "chart.view", { entityType: "Patient", entityId: patientId, patientId });
  const exists = await prisma.patient.count({ where: { id: patientId } });
  if (!exists) throw notFoundError("Patient");
  if (!(await inChartScope(actor, patientId))) {
    await auditSafe({
      actor: asAuditActor(actor),
      action: "chart.access",
      outcome: "DENIED",
      entityType: "Patient",
      entityId: patientId,
      patientId,
      details: { reason: "outside_care_scope" },
    });
    throw forbiddenError();
  }
  if (opts.auditAccess) {
    await audit({
      actor: asAuditActor(actor),
      action: "chart.access",
      entityType: "Patient",
      entityId: patientId,
      patientId,
      details: opts.reason ? { view: opts.reason } : undefined,
    });
  }
}

/** Patient search visibility: front-desk, billing and admin see all identification records; clinicians see their scope. */
export function searchScopeWhere(actor: StaffActor): Prisma.PatientWhereInput | null {
  if (actor.perms.has("patient.register") || actor.perms.has("billing.view") || actor.perms.has("admin.dashboard")) {
    return null;
  }
  if (actor.perms.has("chart.view")) return chartScopeWhere(actor);
  return { id: "__none__" };
}
