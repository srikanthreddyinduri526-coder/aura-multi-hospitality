import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { PurchaseOrderStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

/** Loads vendors, purchase orders, departments, and inventory items for procurement. */
export async function procurementDashboard(actor: StaffActor, f: { status?: string }) {
  await authorize(actor, ["procurement.view", "procurement.manage"]);
  const status = enumParam(PurchaseOrderStatus, f.status);
  const [vendors, orders, departments, inventoryItems] = await Promise.all([
    prisma.vendor.findMany({ orderBy: { name: "asc" } }),
    prisma.purchaseOrder.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        vendor: { select: { name: true, code: true } },
        department: { select: { name: true } },
        items: { include: { inventoryItem: { select: { sku: true, name: true } } } },
      },
    }),
    prisma.department.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.inventoryItem.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, unit: true, unitCostMinor: true } }),
  ]);
  return { vendors, orders, departments, inventoryItems };
}

export const vendorInput = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9-]+$/, "Use capitals, digits and dashes"),
  name: z.string().trim().min(2).max(140),
  gstin: z.string().trim().max(20).optional(),
  contactName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(24),
  email: z.union([z.literal(""), z.email("Enter valid e-mail")]).optional(),
  category: z.string().trim().min(2).max(80),
  paymentTerms: z.string().trim().min(2).max(60).default("Net 30"),
  rating: z.coerce.number().int().min(1).max(5).default(4),
});

export async function createVendor(actor: StaffActor, raw: unknown) {
  await authorize(actor, "procurement.manage");
  const input = vendorInput.parse(raw);
  try {
    const v = await prisma.vendor.create({
      data: {
        code: input.code,
        name: input.name,
        gstin: input.gstin || null,
        contactName: input.contactName,
        phone: input.phone,
        email: input.email || null,
        category: input.category,
        paymentTerms: input.paymentTerms,
        rating: input.rating,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "procurement.vendor_create", entityType: "Vendor", entityId: v.id });
    return v;
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("That vendor code is already in use.", { code: ["Already in use"] });
    throw err;
  }
}

export const createPoInput = z.object({
  vendorId: z.string().min(1),
  departmentId: z.string().optional(),
  expectedDate: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
  description: z.string().trim().min(2).max(160),
  inventoryItemId: z.string().optional(),
  quantity: z.coerce.number().int().min(1).max(100000),
  unitCost: z.string().trim().min(1),
});

/** Creates a new Purchase Order with a line item. */
export async function createPurchaseOrder(actor: StaffActor, raw: unknown) {
  await authorize(actor, "procurement.manage");
  const input = createPoInput.parse(raw);
  const { currency } = await getLocale();
  const unitCostMinor = parseMoneyToMinor(input.unitCost, currency);
  if (unitCostMinor === null) throw validationError("Enter a valid unit cost.", { unitCost: ["Invalid amount"] });
  const vendor = await prisma.vendor.findUnique({ where: { id: input.vendorId } });
  if (!vendor || !vendor.active) throw notFoundError("Vendor");

  const lineTotal = unitCostMinor * input.quantity;
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.create({
      data: {
        number: await nextNumber(tx, "po_seq"),
        vendorId: input.vendorId,
        departmentId: input.departmentId || null,
        expectedDate: input.expectedDate ? new Date(input.expectedDate + "T00:00:00Z") : null,
        totalMinor: lineTotal,
        notes: input.notes || null,
        createdById: actor.userId,
        items: {
          create: {
            description: input.description,
            inventoryItemId: input.inventoryItemId || null,
            quantity: input.quantity,
            unitCostMinor,
            totalMinor: lineTotal,
          },
        },
      },
    });
    await audit({ actor: asAuditActor(actor), action: "procurement.po_create", entityType: "PurchaseOrder", entityId: po.id, details: { number: po.number, totalMinor: lineTotal } }, tx);
    return po;
  });
}

const VALID_PO_NEXT: Record<string, string[]> = {
  DRAFT: ["SUBMITTED", "APPROVED", "CANCELLED"],
  SUBMITTED: ["APPROVED", "CANCELLED"],
  APPROVED: ["ORDERED", "RECEIVED", "CANCELLED"],
  ORDERED: ["RECEIVED", "CANCELLED"],
};

/** Transitions a Purchase Order; receiving goods increments linked InventoryItem stock and logs an InventoryMovement. */
export async function transitionPurchaseOrder(actor: StaffActor, poId: string, nextStatus: "SUBMITTED" | "APPROVED" | "ORDERED" | "RECEIVED" | "CANCELLED") {
  await authorize(actor, "procurement.manage", { entityType: "PurchaseOrder", entityId: poId });
  const po = await prisma.purchaseOrder.findUnique({ where: { id: poId }, include: { items: true } });
  if (!po) throw notFoundError("Purchase order");
  if (!VALID_PO_NEXT[po.status]?.includes(nextStatus)) {
    throw stateError(`Cannot transition PO ${po.number} from ${po.status} to ${nextStatus}.`);
  }

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.purchaseOrder.update({
      where: { id: poId },
      data: {
        status: nextStatus,
        approvedById: nextStatus === "APPROVED" ? actor.userId : po.approvedById,
        approvedAt: nextStatus === "APPROVED" ? now : po.approvedAt,
        receivedById: nextStatus === "RECEIVED" ? actor.userId : po.receivedById,
        receivedAt: nextStatus === "RECEIVED" ? now : po.receivedAt,
      },
    });

    if (nextStatus === "RECEIVED") {
      for (const item of po.items) {
        await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { receivedQty: item.quantity } });
        if (item.inventoryItemId) {
          const inv = await tx.inventoryItem.update({
            where: { id: item.inventoryItemId },
            data: { quantityOnHand: { increment: item.quantity } },
          });
          await tx.inventoryMovement.create({
            data: {
              itemId: item.inventoryItemId,
              type: "RECEIPT",
              quantity: item.quantity,
              balanceAfter: inv.quantityOnHand,
              departmentId: po.departmentId,
              reference: po.number,
              reason: `Goods receipt for ${po.number}`,
              actorId: actor.staffId,
            },
          });
        }
      }
    }
    await audit({ actor: asAuditActor(actor), action: `procurement.po_${nextStatus.toLowerCase()}`, entityType: "PurchaseOrder", entityId: poId, details: { number: po.number } }, tx);
  });
}
