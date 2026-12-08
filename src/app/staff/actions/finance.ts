"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as ins from "@/server/services/insurance";
import * as fin from "@/server/services/finance";
import * as trs from "@/server/services/treasury";
import * as hr from "@/server/services/hr";

const obj = (fd: FormData) => formToObject(fd);

// ── Insurance, TPA & PM-JAY ──

export async function createPayerAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ins.createPayer(await staffForAction("insurance.manage"), obj(fd));
    return { ok: true, message: "Insurance payer / TPA added." };
  });
}

export async function createClaimAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const cl = await ins.createClaim(await staffForAction("insurance.manage"), obj(fd));
    return { ok: true, message: `Claim ${cl.number} filed.` };
  });
}

export async function updateClaimAction(claimId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ins.updateClaim(await staffForAction("insurance.manage"), claimId, obj(fd));
    return { ok: true, message: "Insurance claim updated." };
  });
}

export async function verifyPolicyAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const policyNumber = String(fd.get("policyNumber") ?? "");
    const payerId = String(fd.get("payerId") ?? "") || undefined;
    const result = await ins.verifyPolicyNumber(await staffForAction("insurance.manage"), policyNumber, payerId);
    return { ok: true, data: result };
  });
}

// ── Finance & General Ledger ──

export async function createLedgerAccountAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await fin.createLedgerAccount(await staffForAction("finance.manage"), obj(fd));
    return { ok: true, message: "Ledger account added." };
  });
}

export async function postJournalEntryAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const je = await fin.postJournalEntry(await staffForAction("finance.manage"), obj(fd));
    return { ok: true, message: `Journal entry ${je.number} posted.` };
  });
}

// ── Treasury & Investments ──

export async function createTreasuryInstrumentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const inst = await trs.createInstrument(await staffForAction("treasury.manage"), obj(fd));
    return { ok: true, message: `Treasury instrument ${inst.code} created.` };
  });
}

export async function recordYieldCreditAction(instrumentId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await trs.recordYieldCredit(
      await staffForAction("treasury.manage"),
      instrumentId,
      String(fd.get("amount") ?? ""),
      String(fd.get("notes") ?? ""),
    );
    return { ok: true, message: "Yield credit recorded." };
  });
}

export async function redeemInstrumentAction(instrumentId: string): Promise<ActionResult> {
  return runAction(async () => {
    await trs.redeemInstrument(await staffForAction("treasury.manage"), instrumentId);
    return { ok: true, message: "Treasury instrument redeemed." };
  });
}

// ── HR, Roster, Attendance & Payroll ──

export async function saveEmployeeRecordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await hr.saveEmployeeRecord(await staffForAction("hr.manage"), obj(fd));
    return { ok: true, message: "Employee HR record saved." };
  });
}

export async function assignShiftAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await hr.assignShift(await staffForAction("hr.manage"), obj(fd));
    return { ok: true, message: "Shift assigned." };
  });
}

export async function markAttendanceAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await hr.markAttendance(await staffForAction("hr.manage"), obj(fd));
    return { ok: true, message: "Attendance recorded." };
  });
}

export async function generatePayrollRunAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const year = Number(fd.get("year"));
    const month = Number(fd.get("month"));
    const run = await hr.generatePayrollRun(await staffForAction("hr.manage"), year, month);
    return { ok: true, message: `Payroll generated for ${run.periodLabel}.` };
  });
}

export async function advancePayrollRunAction(runId: string, nextStatus: "APPROVED" | "PAID"): Promise<ActionResult> {
  return runAction(async () => {
    await hr.advancePayrollRun(await staffForAction("hr.manage"), runId, nextStatus);
    return { ok: true, message: nextStatus === "PAID" ? "Payroll marked as paid." : "Payroll run approved." };
  });
}
