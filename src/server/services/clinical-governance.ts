import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { notFoundError } from "../errors";

/** Clinical governance, quality indicators, department oversight, and M&M / credentialing reviews. */
export async function clinicalGovernanceData(actor: StaffActor) {
  await authorize(actor, ["clinical.governance", "department.manage"]);
  const isHospitalWide = actor.careScope === "HOSPITAL" || actor.roles.includes("MEDICAL_DIRECTOR") || actor.roles.includes("SUPER_ADMIN");
  const deptFilter = !isHospitalWide && actor.departmentId ? { departmentId: actor.departmentId } : {};

  const [departments, clinicians, reviews, unsignedDrafts, activeAdmissions, waitingVisits, surgeriesScheduled] = await Promise.all([
    prisma.department.findMany({
      where: { kind: "CLINICAL", active: true, ...( !isHospitalWide && actor.departmentId ? { id: actor.departmentId } : {} ) },
      orderBy: { name: "asc" },
      include: {
        _count: { select: { staff: true, visits: true, admissions: true } },
      },
    }),
    prisma.staffProfile.findMany({
      where: { isClinician: true, ...deptFilter },
      orderBy: { displayName: "asc" },
      include: {
        department: { select: { name: true } },
        user: { select: { status: true } },
        _count: { select: { visits: true, attendingAdmissions: true, surgeonCases: true, anesthesiaCases: true } },
      },
    }),
    prisma.clinicalReview.findMany({
      where: !isHospitalWide && actor.departmentId ? { OR: [{ departmentId: actor.departmentId }, { departmentId: null }] } : {},
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { department: { select: { name: true } }, leadStaff: { select: { displayName: true } } },
    }),
    prisma.clinicalNote.count({ where: { status: "DRAFT" } }),
    prisma.admission.count({ where: { status: "ACTIVE", ...deptFilter } }),
    prisma.visit.count({ where: { status: { in: ["WAITING", "IN_CONSULTATION"] }, ...deptFilter } }),
    prisma.surgicalCase.count({ where: { status: { in: ["SCHEDULED", "PRE_OP", "IN_SURGERY", "RECOVERY"] } } }),
  ]);

  return {
    isHospitalWide,
    departments,
    clinicians,
    reviews,
    kpis: { unsignedDrafts, activeAdmissions, waitingVisits, surgeriesScheduled },
  };
}

export const clinicalReviewInput = z.object({
  title: z.string().trim().min(3).max(160),
  category: z.enum(["M_AND_M", "CREDENTIALING", "PROTOCOL", "INCIDENT"]),
  departmentId: z.string().optional(),
  leadStaffId: z.string().optional(),
  summary: z.string().trim().min(5).max(2000),
  actionPlan: z.string().trim().max(1000).optional(),
});

/** Records a new M&M, credentialing, protocol, or clinical incident review. */
export async function createClinicalReview(actor: StaffActor, raw: unknown) {
  await authorize(actor, ["clinical.governance", "department.manage"]);
  const input = clinicalReviewInput.parse(raw);
  const r = await prisma.clinicalReview.create({
    data: {
      title: input.title,
      category: input.category,
      departmentId: input.departmentId || actor.departmentId || null,
      leadStaffId: input.leadStaffId || actor.staffId,
      summary: input.summary,
      actionPlan: input.actionPlan || null,
      createdById: actor.userId,
    },
  });
  await audit({ actor: asAuditActor(actor), action: "clinical_gov.review_create", entityType: "ClinicalReview", entityId: r.id, details: { category: r.category } });
  return r;
}

export const updateReviewInput = z.object({
  status: z.enum(["OPEN", "IN_REVIEW", "CLOSED"]),
  actionPlan: z.string().trim().max(1000).optional(),
});

/** Updates clinical governance review status and action plan. */
export async function updateClinicalReview(actor: StaffActor, id: string, raw: unknown) {
  await authorize(actor, ["clinical.governance", "department.manage"], { entityType: "ClinicalReview", entityId: id });
  const existing = await prisma.clinicalReview.findUnique({ where: { id } });
  if (!existing) throw notFoundError("Clinical review");
  const input = updateReviewInput.parse(raw);
  const r = await prisma.clinicalReview.update({
    where: { id },
    data: { status: input.status, actionPlan: input.actionPlan || existing.actionPlan },
  });
  await audit({ actor: asAuditActor(actor), action: "clinical_gov.review_update", entityType: "ClinicalReview", entityId: id, details: { status: input.status } });
  return r;
}
