"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as lab from "@/server/services/lab";
import * as pharmacy from "@/server/services/pharmacy";
import * as billing from "@/server/services/billing";

const obj = (fd: FormData) => formToObject(fd);

// ── Laboratory ──
export async function collectSampleAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await lab.collectSample(await staffForAction("lab.work"), orderId, String(fd.get("specimenLabel") ?? ""));
    return { ok: true, message: "Sample collected." };
  });
}
export async function startLabAction(orderId: string): Promise<ActionResult> {
  return runAction(async () => {
    await lab.startProcessing(await staffForAction("lab.work"), orderId);
    return { ok: true, message: "Processing started." };
  });
}
export async function enterResultAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await lab.enterResult(await staffForAction("lab.work"), orderId, obj(fd));
    return { ok: true, message: "Result saved and sent for review. It is not visible to clinicians until released." };
  });
}
export async function releaseResultAction(orderId: string): Promise<ActionResult> {
  return runAction(async () => {
    await lab.releaseResult(await staffForAction("lab.release"), orderId);
    return { ok: true, message: "Result released to the ordering clinician." };
  });
}

// ── Pharmacy ──
export async function dispenseAction(rxId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const o = obj(fd);
    const arr = (k: string) => (Array.isArray(o[k]) ? (o[k] as string[]) : o[k] ? [o[k] as string] : []);
    const lines = arr("itemId").map((itemId, i) => ({ itemId, batchId: arr("batchId")[i], quantity: arr("quantity")[i] || "0" }));
    const res = await pharmacy.dispense(await staffForAction("pharmacy.dispense"), rxId, { idempotencyKey: o.idempotencyKey, lines });
    return { ok: true, message: res.replayed ? "This dispense was already recorded." : "Dispensed. Stock and charges updated." };
  });
}
export async function receiveStockAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await pharmacy.receiveStock(await staffForAction("pharmacy.stock"), obj(fd));
    return { ok: true, message: "Stock received." };
  });
}
export async function adjustStockAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await pharmacy.adjustStock(await staffForAction("pharmacy.stock"), obj(fd));
    return { ok: true, message: "Stock adjusted." };
  });
}

// ── Billing ──
export async function issueInvoiceAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const inv = await billing.issueInvoice(await staffForAction("billing.invoice"), obj(fd));
    return { ok: true, message: `Invoice ${inv.number} issued.`, redirectTo: `/staff/billing/invoices/${inv.id}` };
  });
}
export async function addChargeAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await billing.addManualCharge(await staffForAction("billing.charge"), obj(fd));
    return { ok: true, message: "Charge added." };
  });
}
export async function voidChargeAction(chargeId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await billing.voidCharge(await staffForAction("billing.correct"), chargeId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Charge voided." };
  });
}
export async function postRoomChargesAction(admissionId: string): Promise<ActionResult> {
  return runAction(async () => {
    const n = await billing.refreshAdmissionCharges(await staffForAction("billing.charge"), admissionId);
    return { ok: true, message: n ? `${n} room-day charge(s) posted.` : "Room charges are already up to date." };
  });
}
export async function recordPaymentAction(invoiceId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const p = await billing.recordPayment(await staffForAction("billing.payment"), invoiceId, obj(fd));
    return { ok: true, message: `Payment recorded — receipt ${p.receiptNumber}.`, redirectTo: `/staff/billing/receipts/${p.id}?recorded=1` };
  });
}
export async function reversePaymentAction(paymentId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await billing.reversePayment(await staffForAction("billing.correct"), paymentId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Payment reversed. The original receipt is kept with a reversal note." };
  });
}
export async function voidInvoiceAction(invoiceId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await billing.voidInvoice(await staffForAction("billing.correct"), invoiceId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Invoice voided. Its charges are back in the pending list." };
  });
}
