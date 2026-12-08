"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as inv from "@/server/services/inventory";
import * as proc from "@/server/services/procurement";

const obj = (fd: FormData) => formToObject(fd);

// ── Materials & General Inventory ──

export async function createInventoryItemAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await inv.createInventoryItem(await staffForAction("inventory.manage"), obj(fd));
    return { ok: true, message: "Inventory item created." };
  });
}

export async function recordInventoryMovementAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await inv.recordInventoryMovement(await staffForAction("inventory.manage"), obj(fd));
    return { ok: true, message: "Stock movement recorded." };
  });
}

// ── Procurement & Vendors ──

export async function createVendorAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await proc.createVendor(await staffForAction("procurement.manage"), obj(fd));
    return { ok: true, message: "Vendor added." };
  });
}

export async function createPurchaseOrderAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const po = await proc.createPurchaseOrder(await staffForAction("procurement.manage"), obj(fd));
    return { ok: true, message: `Purchase order ${po.number} created.` };
  });
}

export async function transitionPurchaseOrderAction(
  poId: string,
  nextStatus: "SUBMITTED" | "APPROVED" | "ORDERED" | "RECEIVED" | "CANCELLED",
): Promise<ActionResult> {
  return runAction(async () => {
    await proc.transitionPurchaseOrder(await staffForAction("procurement.manage"), poId, nextStatus);
    return { ok: true, message: nextStatus === "RECEIVED" ? "Goods received and stock updated." : `PO marked ${nextStatus.toLowerCase()}.` };
  });
}
