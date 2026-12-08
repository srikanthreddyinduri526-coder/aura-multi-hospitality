import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { LabOrderStatus, Priority } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { DomainError, notFoundError, stateError, validationError } from "../errors";
import { PAGE_SIZE } from "./patients";

export type LabFilters = { status?: string; priority?: string; q?: string; page?: number; sort?: "oldest" | "newest" | "priority" };

export async function labQueue(actor: StaffActor, f: LabFilters) {
  await authorize(actor, "lab.work");
  const where: Prisma.LabOrderWhereInput = {};
  const status = enumParam(LabOrderStatus, f.status);
  if (status) where.status = status;
  else if (f.status !== "ALL") where.status = { in: ["ORDERED", "COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW"] };
  const priority = enumParam(Priority, f.priority);
  if (priority) where.priority = priority;
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
      { patient: { lastName: { contains: q, mode: "insensitive" } } },
      { patient: { firstName: { contains: q, mode: "insensitive" } } },
      { test: { name: { contains: q, mode: "insensitive" } } },
    ];
  }
  const page = Math.max(1, f.page ?? 1);
  const orderBy: Prisma.LabOrderOrderByWithRelationInput[] =
    f.sort === "newest" ? [{ orderedAt: "desc" }] : f.sort === "oldest" ? [{ orderedAt: "asc" }] : [{ priority: "desc" }, { orderedAt: "asc" }];
  const [total, rows, counts] = await Promise.all([
    prisma.labOrder.count({ where }),
    prisma.labOrder.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        // Lab staff get identification fields only — no clinical notes.
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        test: { select: { name: true, code: true, specimen: true } },
        visit: { select: { number: true } },
        admission: {
          select: {
            number: true,
            bedAssignments: { where: { endedAt: null }, select: { bed: { select: { label: true, room: { select: { ward: { select: { name: true } } } } } } } },
          },
        },
      },
    }),
    prisma.labOrder.groupBy({ by: ["status"], _count: true, where: { status: { not: "CANCELLED" } } }),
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

export async function getLabOrder(actor: StaffActor, orderId: string) {
  await authorize(actor, "lab.work", { entityType: "LabOrder", entityId: orderId });
  const order = await prisma.labOrder.findUnique({
    where: { id: orderId },
    include: {
      patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
      test: true,
      results: { orderBy: { version: "asc" } },
      visit: { select: { number: true } },
      admission: { select: { number: true } },
    },
  });
  if (!order) throw notFoundError("Lab order");
  const ids = [order.orderedById, order.collectedById, order.startedById, order.releasedById, ...order.results.map((r) => r.enteredById)].filter(
    (x): x is string => !!x,
  );
  const staff = await prisma.staffProfile.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } });
  await audit({ actor: asAuditActor(actor), action: "lab.view", entityType: "LabOrder", entityId: orderId, patientId: order.patientId });
  return { order, names: Object.fromEntries(staff.map((s) => [s.id, s.displayName])) as Record<string, string> };
}

async function transition(
  actor: StaffActor,
  orderId: string,
  from: Prisma.EnumLabOrderStatusFilter["in"],
  data: Prisma.LabOrderUpdateManyMutationInput,
  action: string,
  message: string,
) {
  const order = await prisma.labOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Lab order");
  const n = await prisma.labOrder.updateMany({ where: { id: orderId, status: { in: from } }, data });
  if (n.count === 0) throw stateError(message);
  await audit({ actor: asAuditActor(actor), action, entityType: "LabOrder", entityId: orderId, patientId: order.patientId });
}

export async function collectSample(actor: StaffActor, orderId: string, specimenLabel: string) {
  await authorize(actor, "lab.work", { entityType: "LabOrder", entityId: orderId });
  const label = z.string().trim().min(3, "Enter the specimen label / barcode").max(40).parse(specimenLabel);
  await transition(
    actor,
    orderId,
    ["ORDERED"],
    { status: "COLLECTED", collectedAt: new Date(), collectedById: actor.staffId, specimenLabel: label },
    "lab.collect",
    "The sample for this order was already collected or the order was cancelled.",
  );
}

export async function startProcessing(actor: StaffActor, orderId: string) {
  await authorize(actor, "lab.work", { entityType: "LabOrder", entityId: orderId });
  await transition(
    actor,
    orderId,
    ["COLLECTED"],
    { status: "IN_PROGRESS", startedAt: new Date(), startedById: actor.staffId },
    "lab.start",
    "Collect the sample before starting processing.",
  );
}

function computeFlag(test: { refLow: Prisma.Decimal | null; refHigh: Prisma.Decimal | null }, numeric: number | null, requested?: string) {
  if (requested && ["CRITICAL", "ABNORMAL"].includes(requested)) return requested as "CRITICAL" | "ABNORMAL";
  if (numeric === null) return (requested as "NORMAL" | "ABNORMAL") || "NORMAL";
  if (test.refLow !== null && numeric < Number(test.refLow)) return "LOW" as const;
  if (test.refHigh !== null && numeric > Number(test.refHigh)) return "HIGH" as const;
  return "NORMAL" as const;
}

export const resultInput = z.object({
  value: z.string().trim().min(1, "Enter the result").max(500),
  comment: z.string().trim().max(500).optional(),
  flag: z.enum(["", "NORMAL", "ABNORMAL", "CRITICAL"]).optional(),
  reason: z.string().trim().max(300).optional(),
});

/**
 * Enters a result (or a correction). Every entry is a new immutable version and
 * puts the order back in AWAITING_REVIEW; nothing is visible to clinicians
 * until an authorised reviewer releases it.
 */
export async function enterResult(actor: StaffActor, orderId: string, raw: unknown) {
  await authorize(actor, "lab.work", { entityType: "LabOrder", entityId: orderId });
  const input = resultInput.parse(raw);
  const order = await prisma.labOrder.findUnique({ where: { id: orderId }, include: { test: true, results: { orderBy: { version: "desc" }, take: 1 } } });
  if (!order) throw notFoundError("Lab order");
  if (!["IN_PROGRESS", "AWAITING_REVIEW", "RELEASED"].includes(order.status)) {
    throw stateError("Start processing the sample before entering results.");
  }
  const isAmendment = order.status === "RELEASED";
  if (isAmendment && !input.reason) throw validationError("Explain the correction to a released result.", { reason: ["Required for a correction"] });
  const numeric = /^-?\d+(\.\d+)?$/.test(input.value) ? Number(input.value) : null;
  const flag = computeFlag(order.test, numeric, input.flag || undefined);
  const refRange =
    order.test.refText ??
    (order.test.refLow !== null || order.test.refHigh !== null ? `${order.test.refLow ?? ""}–${order.test.refHigh ?? ""}` : null);
  const version = (order.results[0]?.version ?? 0) + 1;
  await prisma.$transaction(async (tx) => {
    const n = await tx.labOrder.updateMany({
      where: { id: orderId, status: order.status },
      data: { status: "AWAITING_REVIEW", ...(isAmendment ? { releasedAt: null, releasedById: null } : {}) },
    });
    if (n.count === 0) throw stateError("This order changed while you were editing. Reload and try again.");
    await tx.labResult.create({
      data: {
        orderId,
        version,
        value: input.value,
        numericValue: numeric,
        unit: order.test.unit,
        refRange,
        flag,
        comment: input.comment || null,
        reason: input.reason || null,
        enteredById: actor.staffId,
      },
    });
    await audit(
      { actor: asAuditActor(actor), action: isAmendment ? "lab.result_amend" : "lab.result_enter", entityType: "LabOrder", entityId: orderId, patientId: order.patientId, details: { version } },
      tx,
    );
  });
}

/** Release requires lab.release and a different person from the one who entered the result. */
export async function releaseResult(actor: StaffActor, orderId: string) {
  await authorize(actor, "lab.release", { entityType: "LabOrder", entityId: orderId });
  const order = await prisma.labOrder.findUnique({ where: { id: orderId }, include: { results: { orderBy: { version: "desc" }, take: 1 } } });
  if (!order) throw notFoundError("Lab order");
  const latest = order.results[0];
  if (order.status !== "AWAITING_REVIEW" || !latest) throw stateError("There is no result awaiting review.");
  if (latest.enteredById === actor.staffId) {
    throw new DomainError("FORBIDDEN", "A second team member must review and release a result you entered.");
  }
  await prisma.$transaction(async (tx) => {
    const n = await tx.labOrder.updateMany({
      where: { id: orderId, status: "AWAITING_REVIEW" },
      data: { status: "RELEASED", releasedAt: new Date(), releasedById: actor.staffId },
    });
    if (n.count === 0) throw stateError("This result was already released.");
    await audit({ actor: asAuditActor(actor), action: "lab.release", entityType: "LabOrder", entityId: orderId, patientId: order.patientId, details: { version: latest.version } }, tx);
  });
}
