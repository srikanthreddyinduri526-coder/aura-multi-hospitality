import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { InvoiceStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type PatientActor, type StaffActor } from "../actor";
import { audit } from "../audit";
import { DomainError, isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";
import { PAGE_SIZE } from "./patients";
import { postRoomCharges } from "./inpatient";

const patientIdFields = { id: true, mrn: true, firstName: true, lastName: true, phone: true } as const;

export type Encounter = { visitId?: string | null; admissionId?: string | null };

function encounterWhere(e: Encounter): Prisma.ChargeWhereInput {
  if (e.visitId) return { visitId: e.visitId, admissionId: null };
  if (e.admissionId) return { admissionId: e.admissionId };
  throw validationError("Choose a visit or admission.");
}

/** Worklist: encounters with charges awaiting invoicing. */
export async function pendingChargeGroups(actor: StaffActor, f: { q?: string; kind?: string }) {
  await authorize(actor, "billing.view");
  const where: Prisma.ChargeWhereInput = { status: "PENDING" };
  if (f.kind === "OP") where.visitId = { not: null };
  if (f.kind === "IP") where.admissionId = { not: null };
  if (f.q?.trim()) {
    const q = f.q.trim();
    where.patient = { OR: [{ mrn: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }] };
  }
  const groups = await prisma.charge.groupBy({
    by: ["patientId", "visitId", "admissionId"],
    where,
    _sum: { amountMinor: true },
    _count: true,
    _min: { createdAt: true },
    orderBy: { _min: { createdAt: "asc" } },
  });
  const patientIds = [...new Set(groups.map((g) => g.patientId))];
  const visitIds = groups.map((g) => g.visitId).filter((x): x is string => !!x);
  const admissionIds = groups.map((g) => g.admissionId).filter((x): x is string => !!x);
  const [patients, visits, admissions] = await Promise.all([
    prisma.patient.findMany({ where: { id: { in: patientIds } }, select: patientIdFields }),
    prisma.visit.findMany({ where: { id: { in: visitIds } }, select: { id: true, number: true, status: true, arrivedAt: true, department: { select: { name: true } } } }),
    prisma.admission.findMany({ where: { id: { in: admissionIds } }, select: { id: true, number: true, status: true, admittedAt: true, dischargedAt: true } }),
  ]);
  const P = new Map(patients.map((p) => [p.id, p]));
  const V = new Map(visits.map((v) => [v.id, v]));
  const A = new Map(admissions.map((a) => [a.id, a]));
  return groups.map((g) => ({
    patient: P.get(g.patientId)!,
    visit: g.visitId ? V.get(g.visitId) ?? null : null,
    admission: g.admissionId ? A.get(g.admissionId) ?? null : null,
    count: g._count,
    totalMinor: g._sum.amountMinor ?? 0,
    oldest: g._min.createdAt,
  }));
}

export async function encounterAccount(actor: StaffActor, e: Encounter) {
  await authorize(actor, "billing.view");
  const filter = encounterWhere(e);
  const [visit, admission] = await Promise.all([
    e.visitId
      ? prisma.visit.findUnique({ where: { id: e.visitId }, include: { patient: { select: patientIdFields }, department: { select: { name: true } }, clinician: { select: { displayName: true } } } })
      : null,
    e.admissionId
      ? prisma.admission.findUnique({ where: { id: e.admissionId }, include: { patient: { select: patientIdFields }, department: { select: { name: true } }, attending: { select: { displayName: true } } } })
      : null,
  ]);
  const ctx = visit ?? admission;
  if (!ctx) throw notFoundError("Visit or admission");
  const [charges, invoices] = await Promise.all([
    prisma.charge.findMany({ where: filter, orderBy: [{ status: "asc" }, { serviceDate: "asc" }] }),
    prisma.invoice.findMany({ where: e.visitId ? { visitId: e.visitId } : { admissionId: e.admissionId }, orderBy: { issuedAt: "desc" }, include: { payments: true } }),
  ]);
  await audit({ actor: asAuditActor(actor), action: "billing.view_account", entityType: e.visitId ? "Visit" : "Admission", entityId: (e.visitId ?? e.admissionId)!, patientId: ctx.patient.id });
  return { visit, admission, patient: ctx.patient, charges, invoices };
}

export const manualChargeInput = z.object({
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  serviceItemId: z.string().min(1, "Choose a service"),
  quantity: z.coerce.number().int().min(1).max(100),
  idempotencyKey: z.string().min(8),
});

export async function addManualCharge(actor: StaffActor, raw: unknown) {
  await authorize(actor, "billing.charge");
  const input = manualChargeInput.parse(raw);
  const item = await prisma.serviceItem.findUnique({ where: { id: input.serviceItemId } });
  if (!item || !item.active) throw validationError("That service is not available.", { serviceItemId: ["Unavailable"] });
  const ctx = input.visitId
    ? await prisma.visit.findUnique({ where: { id: input.visitId }, select: { id: true, patientId: true } })
    : input.admissionId
      ? await prisma.admission.findUnique({ where: { id: input.admissionId }, select: { id: true, patientId: true } })
      : null;
  if (!ctx) throw validationError("Choose a visit or admission.");
  try {
    const c = await prisma.charge.create({
      data: {
        patientId: ctx.patientId,
        visitId: input.visitId || null,
        admissionId: input.admissionId || null,
        serviceItemId: item.id,
        category: item.category,
        description: item.name,
        quantity: input.quantity,
        unitPriceMinor: item.priceMinor,
        amountMinor: item.priceMinor * input.quantity,
        sourceKey: `MANUAL:${input.idempotencyKey}`,
        createdById: actor.userId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "billing.charge_add", entityType: "Charge", entityId: c.id, patientId: ctx.patientId, details: { amountMinor: c.amountMinor } });
  } catch (err) {
    if (isUniqueViolation(err)) return; // duplicate submission — charge already recorded
    throw err;
  }
}

export async function voidCharge(actor: StaffActor, chargeId: string, reasonRaw: string) {
  await authorize(actor, "billing.correct", { entityType: "Charge", entityId: chargeId });
  const reason = z.string().trim().min(5, "Explain the correction").max(300).parse(reasonRaw);
  const c = await prisma.charge.findUnique({ where: { id: chargeId } });
  if (!c) throw notFoundError("Charge");
  const n = await prisma.charge.updateMany({
    where: { id: chargeId, status: "PENDING" },
    data: { status: "VOID", voidedAt: new Date(), voidedById: actor.userId, voidReason: reason },
  });
  if (n.count === 0) throw stateError("Only pending charges can be voided. Void the invoice first.");
  await audit({ actor: asAuditActor(actor), action: "billing.charge_void", entityType: "Charge", entityId: chargeId, patientId: c.patientId, details: { amountMinor: c.amountMinor } });
}

export const issueInvoiceInput = z.object({
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  chargeIds: z.array(z.string().min(1)).min(1, "Select at least one charge"),
  idempotencyKey: z.string().min(8),
});

/** Converts selected pending charges into an itemized invoice (exactly once). */
export async function issueInvoice(actor: StaffActor, raw: unknown) {
  await authorize(actor, "billing.invoice");
  const input = issueInvoiceInput.parse(raw);
  const prior = await prisma.invoice.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) return prior;
  const filter = encounterWhere(input);
  try {
    return await prisma.$transaction(async (tx) => {
      const charges = await tx.charge.findMany({ where: { id: { in: input.chargeIds }, ...filter } });
      if (charges.length !== new Set(input.chargeIds).size) throw validationError("Some charges do not belong to this visit or admission.");
      // Claim the charges; a concurrent invoice for the same charges claims 0 and fails.
      const claimed = await tx.charge.updateMany({
        where: { id: { in: input.chargeIds }, status: "PENDING", ...filter },
        data: { status: "INVOICED" },
      });
      if (claimed.count !== charges.length) throw new DomainError("CONFLICT", "Some charges were already invoiced or voided. Reload and try again.");
      const total = charges.reduce((s, c) => s + c.amountMinor, 0);
      const patientId = charges[0].patientId;
      const invoice = await tx.invoice.create({
        data: {
          number: await nextNumber(tx, "invoice_seq"),
          patientId,
          visitId: input.visitId || null,
          admissionId: input.admissionId || null,
          totalMinor: total,
          status: total === 0 ? "PAID" : "ISSUED",
          issuedById: actor.userId,
          idempotencyKey: input.idempotencyKey,
          lines: {
            create: charges.map((c) => ({
              chargeId: c.id,
              category: c.category,
              description: c.description,
              quantity: c.quantity,
              unitPriceMinor: c.unitPriceMinor,
              amountMinor: c.amountMinor,
              serviceDate: c.serviceDate,
            })),
          },
        },
      });
      await tx.charge.updateMany({ where: { id: { in: input.chargeIds } }, data: { invoiceId: invoice.id } });
      await audit({ actor: asAuditActor(actor), action: "billing.invoice_issue", entityType: "Invoice", entityId: invoice.id, patientId, details: { number: invoice.number, totalMinor: total, lines: charges.length } }, tx);
      return invoice;
    });
  } catch (err) {
    // A concurrent submission with the same key may have won the race (its charge
    // claim makes ours fail before our unique key is checked): return its invoice.
    const again = await prisma.invoice.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (again) return again;
    throw err;
  }
}

/** Posts outstanding room-days for an admission so they can be invoiced. */
export async function refreshAdmissionCharges(actor: StaffActor, admissionId: string) {
  await authorize(actor, "billing.charge", { entityType: "Admission", entityId: admissionId });
  const n = await prisma.$transaction((tx) => postRoomCharges(tx, actor.userId, admissionId));
  const adm = await prisma.admission.findUniqueOrThrow({ where: { id: admissionId }, select: { patientId: true } });
  await audit({ actor: asAuditActor(actor), action: "billing.post_room_charges", entityType: "Admission", entityId: admissionId, patientId: adm.patientId, details: { created: n } });
  return n;
}

export const paymentInput = z.object({
  amount: z.string().trim().min(1, "Enter the amount"),
  method: z.enum(["CASH", "CARD", "UPI", "BANK_TRANSFER", "INSURANCE", "OTHER"], { message: "Choose the payment method" }),
  reference: z.string().trim().max(80).optional(),
  idempotencyKey: z.string().min(8),
});

/** Records an offline payment (partial allowed) exactly once per submission. */
export async function recordPayment(actor: StaffActor, invoiceId: string, raw: unknown) {
  await authorize(actor, "billing.payment", { entityType: "Invoice", entityId: invoiceId });
  const input = paymentInput.parse(raw);
  const { currency } = await getLocale();
  const amountMinor = parseMoneyToMinor(input.amount, currency);
  if (!amountMinor || amountMinor <= 0) throw validationError("Enter a valid amount.", { amount: ["Invalid amount"] });
  if (["CARD", "UPI", "BANK_TRANSFER", "INSURANCE"].includes(input.method) && !input.reference) {
    throw validationError("Enter the transaction reference.", { reference: ["Required for this method"] });
  }
  const prior = await prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (prior) {
    if (prior.invoiceId !== invoiceId) throw stateError("Reload the page and try again.");
    return prior;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ paidMinor: number; totalMinor: number; patientId: string }[]>`
        UPDATE "Invoice" SET "paidMinor" = "paidMinor" + ${amountMinor},
          "status" = (CASE WHEN "paidMinor" + ${amountMinor} >= "totalMinor" THEN 'PAID' ELSE 'PARTIALLY_PAID' END)::"InvoiceStatus"
        WHERE "id" = ${invoiceId} AND "status" IN ('ISSUED', 'PARTIALLY_PAID') AND "paidMinor" + ${amountMinor} <= "totalMinor"
        RETURNING "paidMinor", "totalMinor", "patientId"`;
      if (!rows.length) {
        const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
        if (!inv) throw notFoundError("Invoice");
        if (inv.status === "VOID" || inv.status === "PAID") throw stateError(`This invoice is ${inv.status.toLowerCase()}.`);
        throw validationError("The amount is more than the balance due.", { amount: ["Exceeds balance"] });
      }
      const payment = await tx.payment.create({
        data: {
          receiptNumber: await nextNumber(tx, "receipt_seq"),
          invoiceId,
          patientId: rows[0].patientId,
          amountMinor,
          method: input.method,
          reference: input.reference || null,
          receivedById: actor.userId,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await audit({ actor: asAuditActor(actor), action: "billing.payment", entityType: "Payment", entityId: payment.id, patientId: payment.patientId, details: { invoiceId, amountMinor, method: input.method } }, tx);
      return payment;
    });
  } catch (err) {
    // Same submission racing itself: the winner's guarded balance update makes ours
    // fail first, so look the key up whatever the error was.
    const again = await prisma.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (again && again.invoiceId === invoiceId) return again;
    throw err;
  }
}

export async function reversePayment(actor: StaffActor, paymentId: string, reasonRaw: string) {
  await authorize(actor, "billing.correct", { entityType: "Payment", entityId: paymentId });
  const reason = z.string().trim().min(5, "Explain the reversal").max(300).parse(reasonRaw);
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw notFoundError("Payment");
  await prisma.$transaction(async (tx) => {
    const n = await tx.payment.updateMany({
      where: { id: paymentId, reversedAt: null },
      data: { reversedAt: new Date(), reversedById: actor.userId, reversalReason: reason },
    });
    if (n.count === 0) throw stateError("This payment was already reversed.");
    await tx.$executeRaw`
      UPDATE "Invoice" SET "paidMinor" = "paidMinor" - ${p.amountMinor},
        "status" = (CASE WHEN "paidMinor" - ${p.amountMinor} <= 0 THEN 'ISSUED' ELSE 'PARTIALLY_PAID' END)::"InvoiceStatus"
      WHERE "id" = ${p.invoiceId} AND "status" <> 'VOID'`;
    await audit({ actor: asAuditActor(actor), action: "billing.payment_reverse", entityType: "Payment", entityId: paymentId, patientId: p.patientId, details: { amountMinor: p.amountMinor } }, tx);
  });
}

export async function voidInvoice(actor: StaffActor, invoiceId: string, reasonRaw: string) {
  await authorize(actor, "billing.correct", { entityType: "Invoice", entityId: invoiceId });
  const reason = z.string().trim().min(5, "Explain why the invoice is voided").max(300).parse(reasonRaw);
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { payments: { where: { reversedAt: null } } } });
  if (!inv) throw notFoundError("Invoice");
  if (inv.payments.length) throw stateError("Reverse the recorded payments before voiding this invoice.");
  await prisma.$transaction(async (tx) => {
    const n = await tx.invoice.updateMany({
      where: { id: invoiceId, status: { in: ["ISSUED"] }, paidMinor: 0 },
      data: { status: "VOID", voidedAt: new Date(), voidedById: actor.userId, voidReason: reason },
    });
    if (n.count === 0) throw stateError("Only unpaid invoices can be voided.");
    // Charges return to the pending list for re-invoicing; the void invoice keeps its lines.
    await tx.charge.updateMany({ where: { invoiceId, status: "INVOICED" }, data: { status: "PENDING", invoiceId: null } });
    await audit({ actor: asAuditActor(actor), action: "billing.invoice_void", entityType: "Invoice", entityId: invoiceId, patientId: inv.patientId, details: { number: inv.number } }, tx);
  });
}

export type InvoiceFilters = { status?: string; q?: string; page?: number };

export async function listInvoices(actor: StaffActor, f: InvoiceFilters) {
  await authorize(actor, "billing.view");
  const where: Prisma.InvoiceWhereInput = {};
  if (f.status === "OUTSTANDING") where.status = { in: ["ISSUED", "PARTIALLY_PAID"] };
  else if (enumParam(InvoiceStatus, f.status)) where.status = enumParam(InvoiceStatus, f.status);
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
    prisma.invoice.count({ where }),
    prisma.invoice.findMany({
      where,
      orderBy: { issuedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { patient: { select: patientIdFields }, visit: { select: { number: true } }, admission: { select: { number: true } } },
    }),
  ]);
  return { total, page, pageSize: PAGE_SIZE, rows };
}

const invoiceInclude = {
  patient: { select: { ...patientIdFields, addressLine: true, city: true } },
  visit: { select: { id: true, number: true, arrivedAt: true, department: { select: { name: true } } } },
  admission: { select: { id: true, number: true, admittedAt: true, dischargedAt: true } },
  lines: { orderBy: { serviceDate: "asc" } },
  payments: { orderBy: { receivedAt: "asc" } },
} satisfies Prisma.InvoiceInclude;

export async function getInvoiceForStaff(actor: StaffActor, invoiceId: string) {
  await authorize(actor, "billing.view", { entityType: "Invoice", entityId: invoiceId });
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw notFoundError("Invoice");
  const users = await prisma.user.findMany({
    where: { id: { in: [inv.issuedById, inv.voidedById, ...inv.payments.flatMap((p) => [p.receivedById, p.reversedById])].filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  return { inv, names: Object.fromEntries(users.map((u) => [u.id, u.name])) as Record<string, string> };
}

/** Patient portal: only their own invoices. */
export async function getInvoiceForPatient(actor: PatientActor, invoiceId: string) {
  const inv = await prisma.invoice.findFirst({ where: { id: invoiceId, patientId: actor.patientId }, include: invoiceInclude });
  if (!inv) throw notFoundError("Invoice");
  return inv;
}

export async function getReceipt(actor: StaffActor | PatientActor, paymentId: string) {
  if (actor.kind === "STAFF") await authorize(actor, "billing.view", { entityType: "Payment", entityId: paymentId });
  const p = await prisma.payment.findFirst({
    where: { id: paymentId, ...(actor.kind === "PATIENT" ? { patientId: actor.patientId } : {}) },
    include: {
      invoice: { include: { visit: { select: { number: true } }, admission: { select: { number: true } } } },
      patient: { select: patientIdFields },
    },
  });
  if (!p) throw notFoundError("Receipt");
  const receivedBy = await prisma.user.findUnique({ where: { id: p.receivedById }, select: { name: true } });
  return { p, receivedBy: receivedBy?.name ?? "—" };
}
