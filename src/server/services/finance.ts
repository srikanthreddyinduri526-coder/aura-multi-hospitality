import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { notFoundError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

/** Loads Chart of Accounts, recent Journal Entries, and live hospital P&L metrics. */
export async function financeDashboard(actor: StaffActor) {
  await authorize(actor, ["finance.view", "finance.manage"]);

  const [accounts, entries, chargesByCat, paymentsByMethod, poSpend, payrollSpend] = await Promise.all([
    prisma.ledgerAccount.findMany({
      where: { active: true },
      orderBy: { code: "asc" },
      include: { lines: { select: { debitMinor: true, creditMinor: true } } },
    }),
    prisma.journalEntry.findMany({
      orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
      take: 40,
      include: { lines: { include: { account: { select: { code: true, name: true, type: true } } } } },
    }),
    prisma.charge.groupBy({ by: ["category"], where: { status: { not: "VOID" } }, _sum: { amountMinor: true } }),
    prisma.payment.groupBy({ by: ["method"], where: { reversedAt: null }, _sum: { amountMinor: true } }),
    prisma.purchaseOrder.aggregate({ where: { status: { in: ["APPROVED", "ORDERED", "RECEIVED"] } }, _sum: { totalMinor: true } }),
    prisma.payrollRun.aggregate({ where: { status: { in: ["APPROVED", "PAID"] } }, _sum: { totalNetMinor: true } }),
  ]);

  const accountBalances = accounts.map((a) => {
    const debit = a.lines.reduce((s, l) => s + l.debitMinor, 0);
    const credit = a.lines.reduce((s, l) => s + l.creditMinor, 0);
    const balance = a.type === "ASSET" || a.type === "EXPENSE" ? debit - credit : credit - debit;
    return { id: a.id, code: a.code, name: a.name, type: a.type, debit, credit, balance };
  });

  const ledgerRevenue = accountBalances.filter((a) => a.type === "REVENUE").reduce((s, a) => s + a.balance, 0);
  const ledgerExpenses = accountBalances.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + a.balance, 0);
  const billedRevenue = chargesByCat.reduce((s, c) => s + (c._sum.amountMinor ?? 0), 0);
  const cashCollected = paymentsByMethod.reduce((s, p) => s + (p._sum.amountMinor ?? 0), 0);

  return {
    accounts: accountBalances,
    entries,
    pnl: {
      billedRevenue,
      cashCollected,
      ledgerRevenue,
      ledgerExpenses,
      procurementCommitments: poSpend._sum.totalMinor ?? 0,
      payrollOutflow: payrollSpend._sum.totalNetMinor ?? 0,
      chargesByCategory: chargesByCat.map((c) => ({ category: c.category, totalMinor: c._sum.amountMinor ?? 0 })),
      paymentsByMethod: paymentsByMethod.map((p) => ({ method: p.method, totalMinor: p._sum.amountMinor ?? 0 })),
    },
  };
}

export const ledgerAccountInput = z.object({
  code: z.string().trim().min(2).max(16).regex(/^[A-Z0-9-]+$/),
  name: z.string().trim().min(2).max(100),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]),
});

export async function createLedgerAccount(actor: StaffActor, raw: unknown) {
  await authorize(actor, "finance.manage");
  const input = ledgerAccountInput.parse(raw);
  const acc = await prisma.ledgerAccount.create({ data: input });
  await audit({ actor: asAuditActor(actor), action: "finance.account_create", entityType: "LedgerAccount", entityId: acc.id, details: { code: acc.code } });
  return acc;
}

export const journalPostInput = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(3).max(240),
  reference: z.string().trim().max(80).optional(),
  debitAccountId: z.string().min(1),
  creditAccountId: z.string().min(1),
  amount: z.string().trim().min(1),
  memo: z.string().trim().max(160).optional(),
});

/** Posts a balanced double-entry journal entry (debit = credit). */
export async function postJournalEntry(actor: StaffActor, raw: unknown) {
  await authorize(actor, "finance.manage");
  const input = journalPostInput.parse(raw);
  if (input.debitAccountId === input.creditAccountId) {
    throw validationError("Debit and credit accounts must be different.");
  }
  const { currency } = await getLocale();
  const amountMinor = parseMoneyToMinor(input.amount, currency);
  if (amountMinor === null || amountMinor <= 0) throw validationError("Enter a positive amount.", { amount: ["Invalid amount"] });

  const [debitAcc, creditAcc] = await Promise.all([
    prisma.ledgerAccount.findUnique({ where: { id: input.debitAccountId } }),
    prisma.ledgerAccount.findUnique({ where: { id: input.creditAccountId } }),
  ]);
  if (!debitAcc || !creditAcc) throw notFoundError("Ledger account");

  return prisma.$transaction(async (tx) => {
    const entry = await tx.journalEntry.create({
      data: {
        number: await nextNumber(tx, "journal_seq"),
        entryDate: new Date(input.entryDate + "T00:00:00Z"),
        description: input.description,
        reference: input.reference || null,
        sourceModule: "MANUAL",
        postedById: actor.userId,
        lines: {
          create: [
            { accountId: debitAcc.id, debitMinor: amountMinor, creditMinor: 0, memo: input.memo || null },
            { accountId: creditAcc.id, debitMinor: 0, creditMinor: amountMinor, memo: input.memo || null },
          ],
        },
      },
    });
    await audit({ actor: asAuditActor(actor), action: "finance.journal_post", entityType: "JournalEntry", entityId: entry.id, details: { number: entry.number, amountMinor } }, tx);
    return entry;
  });
}
