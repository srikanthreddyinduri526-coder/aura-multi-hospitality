import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { assertChartAccess } from "../scope";
import { resolveContext } from "./clinical";

export const labOrderInput = z.object({
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  testIds: z.array(z.string().min(1)).min(1, "Choose at least one test").max(20),
  priority: z.enum(["ROUTINE", "URGENT", "EMERGENCY"]).default("ROUTINE"),
  clinicalInfo: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().min(8),
});

/** One order per test; each creates its laboratory charge against the same visit/admission. */
export async function createLabOrders(actor: StaffActor, raw: unknown) {
  const input = labOrderInput.parse(raw);
  await authorize(actor, "order.write", { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const ctx = await resolveContext(input.patientId, input, { requireOpen: true });
  const tests = await prisma.labTest.findMany({ where: { id: { in: input.testIds }, active: true }, include: { serviceItem: true } });
  if (tests.length !== new Set(input.testIds).size) throw validationError("One of the selected tests is not available.", { testIds: ["Unavailable test"] });
  const ids: string[] = [];
  for (const test of tests) {
    const key = `${input.idempotencyKey}:${test.id}`;
    const existing = await prisma.labOrder.findUnique({ where: { idempotencyKey: key } });
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    try {
      const order = await prisma.$transaction(async (tx) => {
        const o = await tx.labOrder.create({
          data: {
            number: await nextNumber(tx, "lab_order_seq"),
            patientId: input.patientId,
            ...ctx,
            testId: test.id,
            priority: input.priority,
            clinicalInfo: input.clinicalInfo || null,
            orderedById: actor.staffId,
            idempotencyKey: key,
          },
        });
        await tx.charge.create({
          data: {
            patientId: input.patientId,
            ...ctx,
            serviceItemId: test.serviceItemId,
            category: "LABORATORY",
            description: test.serviceItem.name,
            quantity: 1,
            unitPriceMinor: test.serviceItem.priceMinor,
            amountMinor: test.serviceItem.priceMinor,
            sourceKey: `LAB:${o.id}`,
            createdById: actor.userId,
          },
        });
        await audit({ actor: asAuditActor(actor), action: "lab.order", entityType: "LabOrder", entityId: o.id, patientId: input.patientId, details: { test: test.code } }, tx);
        return o;
      });
      ids.push(order.id);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const again = await prisma.labOrder.findUnique({ where: { idempotencyKey: key } });
        if (again) {
          ids.push(again.id);
          continue;
        }
      }
      throw err;
    }
  }
  return ids;
}

export async function cancelLabOrder(actor: StaffActor, orderId: string, reasonRaw: string) {
  const order = await prisma.labOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Lab order");
  await authorize(actor, "order.write", { entityType: "LabOrder", entityId: orderId, patientId: order.patientId });
  await assertChartAccess(actor, order.patientId);
  const reason = z.string().trim().min(3, "Enter a reason").max(300).parse(reasonRaw);
  await prisma.$transaction(async (tx) => {
    const n = await tx.labOrder.updateMany({
      where: { id: orderId, status: "ORDERED" },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
    });
    if (n.count === 0) throw stateError("Only orders whose sample has not been collected can be cancelled.");
    const c = await tx.charge.updateMany({
      where: { sourceKey: `LAB:${orderId}`, status: "PENDING" },
      data: { status: "VOID", voidedAt: new Date(), voidedById: actor.userId, voidReason: "Lab order cancelled" },
    });
    await audit({ actor: asAuditActor(actor), action: "lab.cancel", entityType: "LabOrder", entityId: orderId, patientId: order.patientId, details: { chargeVoided: c.count > 0 } }, tx);
  });
}

const rxItem = z.object({
  medicineId: z.string().min(1, "Choose a medicine"),
  dose: z.string().trim().min(1, "Dose required").max(60),
  route: z.string().trim().min(1, "Route required").max(30),
  frequency: z.string().trim().min(1, "Frequency required").max(60),
  durationDays: z.coerce.number().int().min(1, "At least 1 day").max(365),
  quantityPrescribed: z.coerce.number().int().min(1, "Quantity must be at least 1").max(10000),
  instructions: z.string().trim().max(300).optional(),
});

export const prescriptionInput = z.object({
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
  items: z.array(rxItem).min(1, "Add at least one medicine").max(15),
  idempotencyKey: z.string().min(8),
});

export async function createPrescription(actor: StaffActor, raw: unknown) {
  const input = prescriptionInput.parse(raw);
  await authorize(actor, "order.write", { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const existing = await prisma.prescription.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return existing;
  const ctx = await resolveContext(input.patientId, input, { requireOpen: true });
  const meds = await prisma.medicine.findMany({ where: { id: { in: input.items.map((i) => i.medicineId) }, active: true } });
  if (meds.length !== new Set(input.items.map((i) => i.medicineId)).size) throw validationError("One of the medicines is not available.");
  try {
    return await prisma.$transaction(async (tx) => {
      const rx = await tx.prescription.create({
        data: {
          number: await nextNumber(tx, "prescription_seq"),
          patientId: input.patientId,
          ...ctx,
          prescriberId: actor.staffId,
          notes: input.notes || null,
          idempotencyKey: input.idempotencyKey,
          items: {
            create: input.items.map((i) => ({ ...i, instructions: i.instructions || null })),
          },
        },
      });
      await audit({ actor: asAuditActor(actor), action: "prescription.create", entityType: "Prescription", entityId: rx.id, patientId: input.patientId, details: { items: input.items.length } }, tx);
      return rx;
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await prisma.prescription.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return again;
    }
    throw err;
  }
}

export async function cancelPrescription(actor: StaffActor, rxId: string, reasonRaw: string) {
  const rx = await prisma.prescription.findUnique({ where: { id: rxId } });
  if (!rx) throw notFoundError("Prescription");
  await authorize(actor, "order.write", { entityType: "Prescription", entityId: rxId, patientId: rx.patientId });
  await assertChartAccess(actor, rx.patientId);
  const reason = z.string().trim().min(3, "Enter a reason").max(300).parse(reasonRaw);
  const n = await prisma.prescription.updateMany({
    where: { id: rxId, status: { in: ["ACTIVE", "PARTIALLY_DISPENSED"] } },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
  });
  if (n.count === 0) throw stateError("This prescription is already fully dispensed or cancelled.");
  await audit({ actor: asAuditActor(actor), action: "prescription.cancel", entityType: "Prescription", entityId: rxId, patientId: rx.patientId });
}

export const radiologyOrderInput = z.object({
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  modalityIds: z.array(z.string().min(1)).min(1, "Choose at least one imaging scan").max(10),
  priority: z.enum(["ROUTINE", "URGENT", "EMERGENCY"]).default("ROUTINE"),
  clinicalInfo: z.string().trim().max(500).optional(),
  contrastRequired: z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")]).optional().transform((v) => v === true || v === "on" || v === "true"),
  idempotencyKey: z.string().min(8),
});

/** One order per imaging modality; each creates its radiology charge against the encounter. */
export async function createRadiologyOrders(actor: StaffActor, raw: unknown) {
  const input = radiologyOrderInput.parse(raw);
  await authorize(actor, "order.write", { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const ctx = await resolveContext(input.patientId, input, { requireOpen: true });
  const mods = await prisma.radiologyModality.findMany({ where: { id: { in: input.modalityIds }, active: true }, include: { serviceItem: true } });
  if (mods.length !== new Set(input.modalityIds).size) throw validationError("One of the selected scans is not available.", { modalityIds: ["Unavailable scan"] });
  const ids: string[] = [];
  for (const mod of mods) {
    const key = `${input.idempotencyKey}:${mod.id}`;
    const existing = await prisma.radiologyOrder.findUnique({ where: { idempotencyKey: key } });
    if (existing) {
      ids.push(existing.id);
      continue;
    }
    try {
      const order = await prisma.$transaction(async (tx) => {
        const o = await tx.radiologyOrder.create({
          data: {
            number: await nextNumber(tx, "radiology_seq"),
            patientId: input.patientId,
            ...ctx,
            modalityId: mod.id,
            priority: input.priority,
            clinicalInfo: input.clinicalInfo || null,
            contrastRequired: input.contrastRequired,
            orderedById: actor.staffId,
            idempotencyKey: key,
          },
        });
        await tx.charge.create({
          data: {
            patientId: input.patientId,
            ...ctx,
            serviceItemId: mod.serviceItemId,
            category: "RADIOLOGY",
            description: mod.serviceItem.name,
            quantity: 1,
            unitPriceMinor: mod.serviceItem.priceMinor,
            amountMinor: mod.serviceItem.priceMinor,
            sourceKey: `RAD:${o.id}`,
            createdById: actor.userId,
          },
        });
        await audit({ actor: asAuditActor(actor), action: "radiology.order", entityType: "RadiologyOrder", entityId: o.id, patientId: input.patientId, details: { modality: mod.code } }, tx);
        return o;
      });
      ids.push(order.id);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const again = await prisma.radiologyOrder.findUnique({ where: { idempotencyKey: key } });
        if (again) {
          ids.push(again.id);
          continue;
        }
      }
      throw err;
    }
  }
  return ids;
}

export async function cancelRadiologyOrder(actor: StaffActor, orderId: string, reasonRaw: string) {
  const order = await prisma.radiologyOrder.findUnique({ where: { id: orderId } });
  if (!order) throw notFoundError("Radiology order");
  await authorize(actor, "order.write", { entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId });
  await assertChartAccess(actor, order.patientId);
  const reason = z.string().trim().min(3, "Enter a reason").max(300).parse(reasonRaw);
  await prisma.$transaction(async (tx) => {
    const n = await tx.radiologyOrder.updateMany({
      where: { id: orderId, status: { in: ["ORDERED", "SCHEDULED"] } },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
    });
    if (n.count === 0) throw stateError("Only orders whose scan has not been performed can be cancelled.");
    await tx.charge.updateMany({
      where: { sourceKey: `RAD:${orderId}`, status: "PENDING" },
      data: { status: "VOID", voidedAt: new Date(), voidedById: actor.userId, voidReason: "Radiology order cancelled" },
    });
    await audit({ actor: asAuditActor(actor), action: "radiology.cancel", entityType: "RadiologyOrder", entityId: orderId, patientId: order.patientId }, tx);
  });
}

export async function orderCatalog() {
  const [tests, medicines, modalities] = await Promise.all([
    prisma.labTest.findMany({ where: { active: true }, orderBy: { name: "asc" }, include: { serviceItem: { select: { priceMinor: true } } } }),
    prisma.medicine.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.radiologyModality.findMany({ where: { active: true }, orderBy: { name: "asc" }, include: { serviceItem: { select: { priceMinor: true } } } }),
  ]);
  return { tests, medicines, modalities };
}
