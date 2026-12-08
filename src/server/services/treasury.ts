import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

/** Loads treasury investment instruments, transaction ledger, and portfolio yield summary. */
export async function treasuryDashboard(actor: StaffActor) {
  await authorize(actor, ["treasury.view", "treasury.manage"]);
  const [instruments, transactions] = await Promise.all([
    prisma.treasuryInstrument.findMany({ orderBy: [{ status: "asc" }, { startDate: "desc" }] }),
    prisma.treasuryTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { instrument: { select: { code: true, name: true } } },
    }),
  ]);
  const active = instruments.filter((i) => i.status === "ACTIVE");
  const totalPrincipalMinor = active.reduce((s, i) => s + i.principalMinor, 0);
  const totalAccruedMinor = instruments.reduce((s, i) => s + i.accruedYieldMinor, 0);
  const weightedYieldBps = totalPrincipalMinor
    ? Math.round(active.reduce((s, i) => s + i.principalMinor * i.annualYieldBps, 0) / totalPrincipalMinor)
    : 0;

  return {
    instruments,
    transactions,
    summary: { activeCount: active.length, totalPrincipalMinor, totalAccruedMinor, weightedYieldBps },
  };
}

export const instrumentInput = z.object({
  name: z.string().trim().min(2).max(140),
  instrumentType: z.enum(["FIXED_DEPOSIT", "TREASURY_BILL", "MUTUAL_FUND", "CORPORATE_BOND", "RESERVE_ACCOUNT"]),
  institution: z.string().trim().min(2).max(120),
  principal: z.string().trim().min(1),
  annualYieldPct: z.coerce.number().min(0).max(50),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  maturityDate: z.string().optional(),
});

export async function createInstrument(actor: StaffActor, raw: unknown) {
  await authorize(actor, "treasury.manage");
  const input = instrumentInput.parse(raw);
  const { currency } = await getLocale();
  const principalMinor = parseMoneyToMinor(input.principal, currency);
  if (principalMinor === null || principalMinor <= 0) throw validationError("Enter a valid principal.", { principal: ["Invalid amount"] });
  const annualYieldBps = Math.round(input.annualYieldPct * 100);

  try {
    return await prisma.$transaction(async (tx) => {
      const code = await nextNumber(tx, "treasury_seq");
      const inst = await tx.treasuryInstrument.create({
        data: {
          code,
          name: input.name,
          instrumentType: input.instrumentType,
          institution: input.institution,
          principalMinor,
          annualYieldBps,
          startDate: new Date(input.startDate + "T00:00:00Z"),
          maturityDate: input.maturityDate ? new Date(input.maturityDate + "T00:00:00Z") : null,
          managedById: actor.staffId,
        },
      });
      await tx.treasuryTransaction.create({
        data: {
          instrumentId: inst.id,
          type: "DEPOSIT",
          amountMinor: principalMinor,
          notes: "Initial placement",
          actorId: actor.staffId,
        },
      });
      await audit({ actor: asAuditActor(actor), action: "treasury.create", entityType: "TreasuryInstrument", entityId: inst.id, details: { code, principalMinor } }, tx);
      return inst;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("Duplicate treasury code.");
    throw err;
  }
}

export async function recordYieldCredit(actor: StaffActor, instrumentId: string, amountRaw: string, notes?: string) {
  await authorize(actor, "treasury.manage", { entityType: "TreasuryInstrument", entityId: instrumentId });
  const { currency } = await getLocale();
  const amountMinor = parseMoneyToMinor(amountRaw, currency);
  if (amountMinor === null || amountMinor <= 0) throw validationError("Enter a positive yield amount.");

  await prisma.$transaction(async (tx) => {
    const inst = await tx.treasuryInstrument.findUnique({ where: { id: instrumentId } });
    if (!inst) throw notFoundError("Treasury instrument");
    if (inst.status === "REDEEMED") throw stateError("Cannot record yield on a redeemed instrument.");
    await tx.treasuryInstrument.update({
      where: { id: instrumentId },
      data: { accruedYieldMinor: { increment: amountMinor } },
    });
    await tx.treasuryTransaction.create({
      data: { instrumentId, type: "YIELD_CREDIT", amountMinor, notes: notes?.trim() || "Yield credit", actorId: actor.staffId },
    });
    await audit({ actor: asAuditActor(actor), action: "treasury.yield", entityType: "TreasuryInstrument", entityId: instrumentId, details: { amountMinor } }, tx);
  });
}

export async function redeemInstrument(actor: StaffActor, instrumentId: string) {
  await authorize(actor, "treasury.manage", { entityType: "TreasuryInstrument", entityId: instrumentId });
  await prisma.$transaction(async (tx) => {
    const inst = await tx.treasuryInstrument.findUnique({ where: { id: instrumentId } });
    if (!inst) throw notFoundError("Treasury instrument");
    if (inst.status === "REDEEMED") throw stateError("Instrument is already redeemed.");
    await tx.treasuryInstrument.update({
      where: { id: instrumentId },
      data: { status: "REDEEMED" },
    });
    await tx.treasuryTransaction.create({
      data: {
        instrumentId,
        type: "REDEMPTION",
        amountMinor: inst.principalMinor + inst.accruedYieldMinor,
        notes: "Principal + accrued yield redeemed",
        actorId: actor.staffId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "treasury.redeem", entityType: "TreasuryInstrument", entityId: instrumentId }, tx);
  });
}
