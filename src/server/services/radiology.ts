import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { Priority, RadiologyOrderStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { notFoundError, stateError } from "../errors";
import { PAGE_SIZE } from "./patients";

export type RadiologyFilters = { status?: string; priority?: string; q?: string; page?: number };

/** Radiology worklist: identification fields only (no clinical notes), matching lab privacy boundary. */
export async function radiologyQueue(actor: StaffActor, f: RadiologyFilters) {
  await authorize(actor, "radiology.work");
  const where: Prisma.RadiologyOrderWhereInput = {};
  const status = enumParam(RadiologyOrderStatus, f.status);
  if (status) where.status = status;
  else if (f.status !== "ALL") where.status = { in: ["ORDERED", "SCHEDULED", "IMAGING_DONE", "REPORTED"] };
  const priority = enumParam(Priority, f.priority);
  if (priority) where.priority = priority;
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
      { patient: { firstName: { contains: q, mode: "insensitive" } } },
      { patient: { lastName: { contains: q, mode: "insensitive" } } },
      { modality: { name: { contains: q, mode: "insensitive" } } },
    ];
  }
  const page = Math.max(1, f.page ?? 1);
  const [total, rows, counts] = await Promise.all([
    prisma.radiologyOrder.count({ where }),
    prisma.radiologyOrder.findMany({
      where,
      orderBy: [{ priority: "desc" }, { orderedAt: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        modality: true,
        visit: { select: { number: true } },
        admission: { select: { number: true } },
      },
    }),
    prisma.radiologyOrder.groupBy({ by: ["status"], _count: true, where: { status: { not: "CANCELLED" } } }),
  ]);

  const orderers = await prisma.staffProfile.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.orderedById))] } },
    select: { id: true, displayName: true },
  });

  return {
    total,
    page,
    pageSize: PAGE_SIZE,
    rows,
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Record<string, number>,
    orderers: Object.fromEntries(orderers.map((o) => [o.id, o.displayName])) as Record<string, string>,
  };
}

export async function getRadiologyOrder(actor: StaffActor, orderId: string) {
  await authorize(actor, "radiology.work", { entityType: "RadiologyOrder", entityId: orderId });
  const order = await prisma.radiologyOrder.findUnique({
    where: { id: orderId },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
      modality: true,
      visit: { select: { number: true } },
      admission: { select: { number: true } },
    },
  });
  if (!order) throw notFoundError("Radiology order");
  const ids = [order.orderedById, order.performedById, order.reportedById, order.verifiedById].filter((x): x is string => !!x);
  const staff = await prisma.staffProfile.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } });
  await audit({ actor: asAuditActor(actor), action: "radiology.view", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId });
  return { order, names: Object.fromEntries(staff.map((s) => [s.id, s.displayName])) as Record<string, string> };
}

export async function scheduleRadiologyScan(actor: StaffActor, orderId: string, scheduledForRaw: string) {
  await authorize(actor, "radiology.work", { entityType: "RadiologyOrder", entityId: orderId });
  const when = new Date(scheduledForRaw);
  if (isNaN(when.getTime())) throw stateError("Enter a valid scheduled date and time.");
  const order = await prisma.radiologyOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Radiology order");
  const n = await prisma.radiologyOrder.updateMany({
    where: { id: orderId, status: "ORDERED" },
    data: { status: "SCHEDULED", scheduledFor: when },
  });
  if (n.count === 0) throw stateError("Order must be in ORDERED state to schedule.");
  await audit({ actor: asAuditActor(actor), action: "radiology.schedule", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId });
}

export async function markImagingDone(actor: StaffActor, orderId: string) {
  await authorize(actor, "radiology.work", { entityType: "RadiologyOrder", entityId: orderId });
  const order = await prisma.radiologyOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Radiology order");
  const n = await prisma.radiologyOrder.updateMany({
    where: { id: orderId, status: { in: ["ORDERED", "SCHEDULED"] } },
    data: { status: "IMAGING_DONE", performedById: actor.staffId, performedAt: new Date() },
  });
  if (n.count === 0) throw stateError("Scan has already been completed or cancelled.");
  await audit({ actor: asAuditActor(actor), action: "radiology.perform", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId });
}

export const reportInput = z.object({
  findings: z.string().trim().min(5, "Enter scan findings").max(4000),
  impression: z.string().trim().min(3, "Enter clinical impression").max(1500),
});

export async function enterRadiologyReport(actor: StaffActor, orderId: string, raw: unknown) {
  await authorize(actor, "radiology.work", { entityType: "RadiologyOrder", entityId: orderId });
  const input = reportInput.parse(raw);
  const order = await prisma.radiologyOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Radiology order");
  const n = await prisma.radiologyOrder.updateMany({
    where: { id: orderId, status: { in: ["IMAGING_DONE", "REPORTED"] } },
    data: {
      status: "REPORTED",
      findings: input.findings,
      impression: input.impression,
      reportedById: actor.staffId,
      reportedAt: new Date(),
    },
  });
  if (n.count === 0) throw stateError("Complete the imaging scan before entering the report.");
  await audit({ actor: asAuditActor(actor), action: "radiology.report", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId });
}

export async function verifyRadiologyReport(actor: StaffActor, orderId: string, publishToPatient: boolean) {
  await authorize(actor, "radiology.verify", { entityType: "RadiologyOrder", entityId: orderId });
  const order = await prisma.radiologyOrder.findUnique({ where: { id: orderId }, include: { modality: true } });
  if (!order) throw notFoundError("Radiology order");
  if (order.status !== "REPORTED") throw stateError("A report must be entered before verification.");

  await prisma.$transaction(async (tx) => {
    const n = await tx.radiologyOrder.updateMany({
      where: { id: orderId, status: "REPORTED" },
      data: { status: "VERIFIED", verifiedById: actor.staffId, verifiedAt: new Date() },
    });
    if (n.count === 0) throw stateError("Order status changed concurrently.");

    if (publishToPatient) {
      await tx.patientDocument.create({
        data: {
          patientId: order.patientId,
          visitId: order.visitId,
          admissionId: order.admissionId,
          type: "RADIOLOGY_REPORT",
          title: `${order.modality.name} (${order.number})`,
          body: {
            sections: [
              { heading: "Modality", text: `${order.modality.name} — ${order.modality.bodyPart}` },
              { heading: "Findings", text: order.findings ?? "" },
              { heading: "Impression", text: order.impression ?? "" },
            ],
          },
          status: "PUBLISHED",
          authorId: actor.staffId,
          publishedAt: new Date(),
          publishedById: actor.staffId,
          sourceRadiologyOrderId: order.id,
        },
      });
    }
    await audit({ actor: asAuditActor(actor), action: "radiology.verify", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId }, tx);
  });
}
