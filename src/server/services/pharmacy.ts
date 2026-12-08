import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { PrescriptionStatus, StockMovementType } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { DomainError, isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { getLocale } from "../settings";
import { hospitalDateKey } from "@/lib/format";
import { PAGE_SIZE } from "./patients";

async function todayUtcDate(): Promise<Date> {
  const { timezone } = await getLocale();
  return new Date(hospitalDateKey(new Date(), timezone) + "T00:00:00Z");
}

export type RxFilters = { status?: string; q?: string; page?: number };

export async function prescriptionQueue(actor: StaffActor, f: RxFilters) {
  await authorize(actor, "pharmacy.dispense");
  const where: Prisma.PrescriptionWhereInput = {};
  const status = enumParam(PrescriptionStatus, f.status);
  if (status) where.status = status;
  else if (f.status !== "ALL") where.status = { in: ["ACTIVE", "PARTIALLY_DISPENSED"] };
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { patient: { mrn: { contains: q, mode: "insensitive" } } },
      { patient: { lastName: { contains: q, mode: "insensitive" } } },
      { patient: { firstName: { contains: q, mode: "insensitive" } } },
    ];
  }
  const page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([
    prisma.prescription.count({ where }),
    prisma.prescription.findMany({
      where,
      orderBy: { createdAt: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        items: { select: { quantityPrescribed: true, quantityDispensed: true, medicine: { select: { name: true, strength: true } } } },
        visit: { select: { number: true } },
        admission: {
          select: {
            number: true,
            bedAssignments: { where: { endedAt: null }, select: { bed: { select: { label: true, room: { select: { ward: { select: { name: true } } } } } } } },
          },
        },
      },
    }),
  ]);
  const prescribers = await prisma.staffProfile.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.prescriberId))] } },
    select: { id: true, displayName: true },
  });
  return { total, page, pageSize: PAGE_SIZE, rows, prescribers: Object.fromEntries(prescribers.map((p) => [p.id, p.displayName])) as Record<string, string> };
}

export async function getPrescriptionForDispensing(actor: StaffActor, rxId: string) {
  await authorize(actor, "pharmacy.dispense", { entityType: "Prescription", entityId: rxId });
  const today = await todayUtcDate();
  const rx = await prisma.prescription.findUnique({
    where: { id: rxId },
    include: {
      patient: {
        select: {
          id: true,
          mrn: true,
          firstName: true,
          lastName: true,
          dateOfBirth: true,
          sex: true,
          // Allergies are safety-critical for dispensing.
          allergies: { where: { active: true }, select: { substance: true, severity: true, reaction: true } },
        },
      },
      items: {
        include: {
          medicine: {
            include: {
              batches: { where: { quantityOnHand: { gt: 0 }, expiryDate: { gt: today } }, orderBy: { expiryDate: "asc" } },
            },
          },
          dispenseLines: { include: { batch: { select: { batchNo: true } }, dispense: { select: { createdAt: true, dispensedById: true } } } },
        },
      },
      dispenses: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!rx) throw notFoundError("Prescription");
  const staff = await prisma.staffProfile.findMany({
    where: { id: { in: [rx.prescriberId, ...rx.dispenses.map((d) => d.dispensedById)] } },
    select: { id: true, displayName: true },
  });
  await audit({ actor: asAuditActor(actor), action: "prescription.view", entityType: "Prescription", entityId: rxId, patientId: rx.patientId });
  return { rx, names: Object.fromEntries(staff.map((s) => [s.id, s.displayName])) as Record<string, string> };
}

export const dispenseInput = z.object({
  idempotencyKey: z.string().min(8),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        batchId: z.string().min(1, "Choose a batch"),
        quantity: z.coerce.number().int().min(0).max(10000),
      }),
    )
    .transform((ls) => ls.filter((l) => l.quantity > 0))
    .refine((ls) => ls.length > 0, "Enter a quantity to dispense"),
});

/**
 * Dispenses against a prescription. Stock decrement, dispense lines, stock
 * movements, prescription progress and pharmacy charges are written in one
 * transaction; guarded updates make concurrent dispensing unable to oversell
 * stock or exceed the prescribed quantity, and the idempotency key makes a
 * retried submission return the original dispense.
 */
export async function dispense(actor: StaffActor, rxId: string, raw: unknown) {
  await authorize(actor, "pharmacy.dispense", { entityType: "Prescription", entityId: rxId });
  const input = dispenseInput.parse(raw);
  const prior = await prisma.dispense.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) {
    if (prior.prescriptionId !== rxId) throw stateError("Reload the page and try again.");
    return { dispenseId: prior.id, replayed: true };
  }
  const rx = await prisma.prescription.findUnique({ where: { id: rxId }, include: { items: { include: { medicine: true } } } });
  if (!rx) throw notFoundError("Prescription");
  if (rx.status === "CANCELLED" || rx.status === "DISPENSED") throw stateError(`This prescription is ${rx.status.toLowerCase()}.`);
  const today = await todayUtcDate();
  try {
    return await prisma.$transaction(async (tx) => {
      const d = await tx.dispense.create({
        data: { prescriptionId: rxId, dispensedById: actor.staffId, idempotencyKey: input.idempotencyKey },
      });
      for (const line of input.lines) {
        const item = rx.items.find((i) => i.id === line.itemId);
        if (!item) throw validationError("A dispensed item does not belong to this prescription.");
        // Guarded stock decrement: same medicine, not expired, enough on hand.
        const updated = await tx.$queryRaw<{ quantityOnHand: number; batchNo: string }[]>`
          UPDATE "StockBatch" SET "quantityOnHand" = "quantityOnHand" - ${line.quantity}
          WHERE "id" = ${line.batchId} AND "medicineId" = ${item.medicineId}
            AND "expiryDate" > ${today} AND "quantityOnHand" >= ${line.quantity}
          RETURNING "quantityOnHand", "batchNo"`;
        if (updated.length === 0) {
          const batch = await tx.stockBatch.findUnique({ where: { id: line.batchId } });
          if (!batch || batch.medicineId !== item.medicineId) throw validationError(`Choose a batch of ${item.medicine.name}.`);
          if (batch.expiryDate <= today) throw new DomainError("STATE", `Batch ${batch.batchNo} of ${item.medicine.name} has expired and cannot be dispensed.`);
          throw new DomainError("CONFLICT", `Only ${batch.quantityOnHand} ${item.medicine.unit} of ${item.medicine.name} left in batch ${batch.batchNo}.`);
        }
        // Guarded prescription progress: never beyond the prescribed quantity.
        const progressed = await tx.$executeRaw`
          UPDATE "PrescriptionItem" SET "quantityDispensed" = "quantityDispensed" + ${line.quantity}
          WHERE "id" = ${item.id} AND "quantityDispensed" + ${line.quantity} <= "quantityPrescribed"`;
        if (progressed === 0) {
          const fresh = await tx.prescriptionItem.findUniqueOrThrow({ where: { id: item.id } });
          throw new DomainError(
            "CONFLICT",
            `${item.medicine.name}: only ${fresh.quantityPrescribed - fresh.quantityDispensed} remaining to dispense.`,
          );
        }
        const dl = await tx.dispenseLine.create({
          data: { dispenseId: d.id, itemId: item.id, batchId: line.batchId, quantity: line.quantity },
        });
        await tx.stockMovement.create({
          data: {
            batchId: line.batchId,
            medicineId: item.medicineId,
            type: "DISPENSE",
            quantity: -line.quantity,
            balanceAfter: updated[0].quantityOnHand,
            dispenseId: d.id,
            actorId: actor.staffId,
            reason: rx.number,
          },
        });
        await tx.charge.create({
          data: {
            patientId: rx.patientId,
            visitId: rx.visitId,
            admissionId: rx.admissionId,
            category: "PHARMACY",
            description: `${item.medicine.name} ${item.medicine.strength} (batch ${updated[0].batchNo})`,
            quantity: line.quantity,
            unitPriceMinor: item.medicine.unitPriceMinor,
            amountMinor: line.quantity * item.medicine.unitPriceMinor,
            sourceKey: `DISPENSE_LINE:${dl.id}`,
            createdById: actor.userId,
          },
        });
      }
      const items = await tx.prescriptionItem.findMany({ where: { prescriptionId: rxId } });
      const done = items.every((i) => i.quantityDispensed >= i.quantityPrescribed);
      await tx.prescription.update({ where: { id: rxId }, data: { status: done ? "DISPENSED" : "PARTIALLY_DISPENSED" } });
      await audit(
        {
          actor: asAuditActor(actor),
          action: "pharmacy.dispense",
          entityType: "Dispense",
          entityId: d.id,
          patientId: rx.patientId,
          details: { prescription: rx.number, lines: input.lines.length, complete: done },
        },
        tx,
      );
      return { dispenseId: d.id, replayed: false };
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await prisma.dispense.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (again) return { dispenseId: again.id, replayed: true };
    }
    throw err;
  }
}

// ── Stock ──────────────────────────────────────────────────────────────────

export async function stockOverview(actor: StaffActor, f: { q?: string; filter?: string }) {
  await authorize(actor, ["pharmacy.stock", "pharmacy.dispense"]);
  const today = await todayUtcDate();
  const soon = new Date(today.getTime() + 60 * 86400_000);
  const meds = await prisma.medicine.findMany({
    where: f.q?.trim() ? { OR: [{ name: { contains: f.q.trim(), mode: "insensitive" } }, { code: { contains: f.q.trim(), mode: "insensitive" } }] } : {},
    orderBy: { name: "asc" },
    include: { batches: { orderBy: { expiryDate: "asc" } } },
  });
  const rows = meds.map((m) => {
    const usable = m.batches.filter((b) => b.expiryDate > today);
    const onHand = usable.reduce((s, b) => s + b.quantityOnHand, 0);
    const expired = m.batches.filter((b) => b.expiryDate <= today).reduce((s, b) => s + b.quantityOnHand, 0);
    const nextExpiry = usable.find((b) => b.quantityOnHand > 0)?.expiryDate ?? null;
    return {
      ...m,
      onHand,
      expired,
      nextExpiry,
      low: onHand <= m.reorderLevel,
      expiringSoon: usable.some((b) => b.quantityOnHand > 0 && b.expiryDate <= soon),
    };
  });
  const filtered =
    f.filter === "low" ? rows.filter((r) => r.low) : f.filter === "expiring" ? rows.filter((r) => r.expiringSoon || r.expired > 0) : rows;
  return { rows: filtered, today };
}

export const receiveInput = z.object({
  medicineId: z.string().min(1, "Choose a medicine"),
  batchNo: z.string().trim().min(2, "Enter the batch number").max(40),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the expiry date"),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1").max(100000),
});

export async function receiveStock(actor: StaffActor, raw: unknown) {
  await authorize(actor, "pharmacy.stock");
  const input = receiveInput.parse(raw);
  const expiry = new Date(input.expiryDate + "T00:00:00Z");
  if (expiry <= (await todayUtcDate())) throw validationError("Expired stock cannot be received.", { expiryDate: ["Must be in the future"] });
  await prisma.$transaction(async (tx) => {
    const existing = await tx.stockBatch.findUnique({ where: { medicineId_batchNo: { medicineId: input.medicineId, batchNo: input.batchNo } } });
    if (existing && existing.expiryDate.getTime() !== expiry.getTime()) {
      throw validationError("This batch number is already recorded with a different expiry date.", { expiryDate: ["Mismatch"] });
    }
    const batch = existing
      ? await tx.stockBatch.update({ where: { id: existing.id }, data: { quantityOnHand: { increment: input.quantity } } })
      : await tx.stockBatch.create({ data: { medicineId: input.medicineId, batchNo: input.batchNo, expiryDate: expiry, quantityOnHand: input.quantity } });
    await tx.stockMovement.create({
      data: { batchId: batch.id, medicineId: input.medicineId, type: "RECEIPT", quantity: input.quantity, balanceAfter: batch.quantityOnHand, actorId: actor.staffId, reason: "Goods received" },
    });
    await audit({ actor: asAuditActor(actor), action: "pharmacy.receive", entityType: "StockBatch", entityId: batch.id, details: { quantity: input.quantity } }, tx);
  });
}

export const adjustInput = z.object({
  batchId: z.string().min(1),
  delta: z.coerce.number().int().refine((n) => n !== 0, "Enter a non-zero adjustment"),
  reason: z.string().trim().min(5, "Explain the adjustment").max(200),
});

export async function adjustStock(actor: StaffActor, raw: unknown) {
  await authorize(actor, "pharmacy.stock");
  const input = adjustInput.parse(raw);
  await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ quantityOnHand: number; medicineId: string }[]>`
      UPDATE "StockBatch" SET "quantityOnHand" = "quantityOnHand" + ${input.delta}
      WHERE "id" = ${input.batchId} AND "quantityOnHand" + ${input.delta} >= 0
      RETURNING "quantityOnHand", "medicineId"`;
    if (!rows.length) throw validationError("The adjustment would make stock negative.", { delta: ["Too large"] });
    await tx.stockMovement.create({
      data: { batchId: input.batchId, medicineId: rows[0].medicineId, type: "ADJUSTMENT", quantity: input.delta, balanceAfter: rows[0].quantityOnHand, actorId: actor.staffId, reason: input.reason },
    });
    await audit({ actor: asAuditActor(actor), action: "pharmacy.adjust", entityType: "StockBatch", entityId: input.batchId, details: { delta: input.delta } }, tx);
  });
}

export async function stockMovements(actor: StaffActor, f: { medicineId?: string; type?: string; page?: number }) {
  await authorize(actor, ["pharmacy.stock", "pharmacy.dispense"]);
  const where: Prisma.StockMovementWhereInput = {};
  if (f.medicineId) where.medicineId = f.medicineId;
  const type = enumParam(StockMovementType, f.type);
  if (type) where.type = type;
  const page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        medicine: { select: { name: true, strength: true, unit: true } },
        batch: { select: { batchNo: true, expiryDate: true } },
        dispense: { select: { id: true, prescription: { select: { id: true, number: true, patient: { select: { mrn: true } } } } } },
      },
    }),
  ]);
  const actors = await prisma.staffProfile.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } }, select: { id: true, displayName: true } });
  return { total, page, pageSize: PAGE_SIZE, rows, names: Object.fromEntries(actors.map((a) => [a.id, a.displayName])) as Record<string, string> };
}
