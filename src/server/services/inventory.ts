import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { InventoryCategory } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

/** Lists hospital materials & general inventory items, low-stock count, and recent ledger movements. */
export async function inventoryDashboard(actor: StaffActor, f: { category?: string; filter?: string; q?: string }) {
  await authorize(actor, ["inventory.view", "inventory.manage"]);
  const category = enumParam(InventoryCategory, f.category);
  const items = await prisma.inventoryItem.findMany({
    where: {
      active: true,
      ...(category ? { category } : {}),
      ...(f.q?.trim()
        ? {
            OR: [
              { name: { contains: f.q.trim(), mode: "insensitive" } },
              { sku: { contains: f.q.trim(), mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  const filtered = f.filter === "low" ? items.filter((i) => i.quantityOnHand <= i.reorderLevel) : items;
  const lowCount = items.filter((i) => i.quantityOnHand <= i.reorderLevel).length;
  const totalValueMinor = items.reduce((sum, i) => sum + i.quantityOnHand * i.unitCostMinor, 0);

  const [movements, departments] = await Promise.all([
    prisma.inventoryMovement.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { item: { select: { sku: true, name: true, unit: true } }, department: { select: { name: true } } },
    }),
    prisma.department.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return { items: filtered, lowCount, totalValueMinor, movements, departments };
}

export const inventoryItemInput = z.object({
  sku: z.string().trim().min(2).max(24).regex(/^[A-Z0-9-]+$/, "Use capitals, digits and dashes"),
  name: z.string().trim().min(2).max(120),
  category: z.enum(["SURGICAL_CONSUMABLE", "PPE", "LAB_REAGENT", "IMPLANT", "EQUIPMENT", "LINEN", "GENERAL"]),
  unit: z.string().trim().min(1).max(30),
  unitCost: z.string().trim().min(1),
  reorderLevel: z.coerce.number().int().min(0).max(100000),
  location: z.string().trim().max(80).optional(),
  openingStock: z.coerce.number().int().min(0).max(100000).default(0),
});

export async function createInventoryItem(actor: StaffActor, raw: unknown) {
  await authorize(actor, "inventory.manage");
  const input = inventoryItemInput.parse(raw);
  const { currency } = await getLocale();
  const unitCostMinor = parseMoneyToMinor(input.unitCost, currency);
  if (unitCostMinor === null) throw validationError("Enter a valid unit cost.", { unitCost: ["Invalid amount"] });

  try {
    return await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.create({
        data: {
          sku: input.sku,
          name: input.name,
          category: input.category,
          unit: input.unit,
          unitCostMinor,
          quantityOnHand: input.openingStock,
          reorderLevel: input.reorderLevel,
          location: input.location || null,
        },
      });
      if (input.openingStock > 0) {
        await tx.inventoryMovement.create({
          data: {
            itemId: item.id,
            type: "RECEIPT",
            quantity: input.openingStock,
            balanceAfter: input.openingStock,
            reason: "Opening stock",
            actorId: actor.staffId,
          },
        });
      }
      await audit({ actor: asAuditActor(actor), action: "inventory.item_create", entityType: "InventoryItem", entityId: item.id, details: { sku: item.sku } }, tx);
      return item;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("That SKU is already in use.", { sku: ["Already in use"] });
    throw err;
  }
}

export const stockMoveInput = z.object({
  itemId: z.string().min(1),
  type: z.enum(["RECEIPT", "ISSUE", "ADJUSTMENT", "RETURN"]),
  quantity: z.coerce.number().int().min(1).max(100000),
  departmentId: z.string().optional(),
  reference: z.string().trim().max(80).optional(),
  reason: z.string().trim().min(2, "Enter a reason").max(300),
});

/** Records an inventory receipt, department issue, return, or stock adjustment with atomic balance check. */
export async function recordInventoryMovement(actor: StaffActor, raw: unknown) {
  await authorize(actor, "inventory.manage");
  const input = stockMoveInput.parse(raw);
  const delta = input.type === "ISSUE" ? -input.quantity : input.quantity;

  await prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findUnique({ where: { id: input.itemId } });
    if (!item) throw notFoundError("Inventory item");
    const nextQty = item.quantityOnHand + delta;
    if (nextQty < 0) throw stateError(`Insufficient stock for ${item.name} (${item.quantityOnHand} ${item.unit} available).`);

    const updated = await tx.inventoryItem.update({
      where: { id: item.id },
      data: { quantityOnHand: nextQty },
    });
    await tx.inventoryMovement.create({
      data: {
        itemId: item.id,
        type: input.type,
        quantity: delta,
        balanceAfter: updated.quantityOnHand,
        departmentId: input.departmentId || null,
        reference: input.reference || null,
        reason: input.reason,
        actorId: actor.staffId,
      },
    });
    await audit({
      actor: asAuditActor(actor),
      action: `inventory.${input.type.toLowerCase()}`,
      entityType: "InventoryItem",
      entityId: item.id,
      details: { delta, balanceAfter: updated.quantityOnHand },
    }, tx);
  });
}
