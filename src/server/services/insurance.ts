import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { ClaimStatus } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { nextNumber } from "../numbering";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

export const PMJAY_ANNUAL_CAP_MINOR = 500_000 * 100; // ₹5,00,000 in paise

const POLICY_RE = /^[A-Za-z0-9][A-Za-z0-9/.\-\s]{4,39}$/;

/** Validates a real health insurance / TPA / PM-JAY / CGHS policy number format. */
export function validatePolicyNumber(raw: string): { ok: true; normalized: string; schemeHint: string } | { ok: false; reason: string } {
  const normalized = raw.trim().toUpperCase();
  if (normalized.length < 6 || normalized.length > 40) {
    return { ok: false, reason: "Policy number must be between 6 and 40 characters." };
  }
  if (!POLICY_RE.test(normalized)) {
    return { ok: false, reason: "Policy number may only contain letters, digits, /, -, and ." };
  }
  const alnum = normalized.replace(/[^A-Z0-9]/g, "");
  if (alnum.length < 5 || !/\d/.test(alnum)) {
    return { ok: false, reason: "Enter a valid alphanumeric policy number containing digits." };
  }
  if (/^(.)\1+$/.test(alnum) || /^(012345|123456|987654|ABCDEF)/.test(alnum)) {
    return { ok: false, reason: "Placeholder or sequential dummy policy numbers are not accepted." };
  }

  let schemeHint = "Private TPA / Commercial Insurer";
  if (/^(PMJAY|PM-JAY|AB-|ABHA)/.test(normalized) || /^\d{2}-\d{4}-\d{4}-\d{4}$/.test(normalized)) {
    schemeHint = "Ayushman Bharat PM-JAY / ABHA";
  } else if (/^(CGHS|ECHS)/.test(normalized)) {
    schemeHint = "CGHS / ECHS Government Scheme";
  } else if (/^(P\/|STAR)/.test(normalized)) {
    schemeHint = "Star Health & Allied Insurance";
  } else if (/^(4012\/|4034\/|ICICI)/.test(normalized)) {
    schemeHint = "ICICI Lombard Health Insurance";
  } else if (/^(OG-|BAJAJ)/.test(normalized)) {
    schemeHint = "Bajaj Allianz Health";
  } else if (/^(HDFC|28\d{2}|29\d{2})/.test(normalized)) {
    schemeHint = "HDFC ERGO Health";
  }

  return { ok: true, normalized, schemeHint };
}

export type PolicyVerificationResult = {
  valid: boolean;
  policyNumber: string;
  schemeHint: string;
  reason?: string;
  matchedPatient: { id: string; mrn: string; name: string; abhaNumber: string | null } | null;
  matchedPayer: { id: string; code: string; name: string; annualCapMinor: number | null } | null;
  usedMinor: number;
  remainingCapMinor: number | null;
  claims: { id: string; number: string; status: string; claimedMinor: number; settledMinor: number; payerName: string }[];
};

/** Verifies a policy number format, detects scheme/insurer, and returns hospital claims & cap usage. */
export async function verifyPolicyNumber(actor: StaffActor, rawPolicy: string, payerId?: string): Promise<PolicyVerificationResult> {
  await authorize(actor, "insurance.manage");
  const check = validatePolicyNumber(rawPolicy);
  if (!check.ok) {
    await audit({
      actor: asAuditActor(actor),
      action: "insurance.policy_verify",
      outcome: "FAILURE",
      details: { reason: "invalid_format" },
    });
    return {
      valid: false,
      policyNumber: rawPolicy.trim(),
      schemeHint: "Invalid",
      reason: check.reason,
      matchedPatient: null,
      matchedPayer: null,
      usedMinor: 0,
      remainingCapMinor: null,
      claims: [],
    };
  }

  const [claims, patientByAbha, selectedPayer] = await Promise.all([
    prisma.insuranceClaim.findMany({
      where: {
        OR: [
          { policyNumber: { equals: check.normalized, mode: "insensitive" } },
          { abhaOrFamilyId: { equals: check.normalized, mode: "insensitive" } },
        ],
      },
      orderBy: { createdAt: "desc" },
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, abhaNumber: true } },
        payer: { select: { id: true, code: true, name: true, annualCapMinor: true } },
      },
    }),
    prisma.patient.findFirst({
      where: { abhaNumber: { equals: check.normalized, mode: "insensitive" } },
      select: { id: true, mrn: true, firstName: true, lastName: true, abhaNumber: true },
    }),
    payerId ? prisma.insurancePayer.findUnique({ where: { id: payerId }, select: { id: true, code: true, name: true, annualCapMinor: true } }) : null,
  ]);

  const latest = claims[0];
  const matchedPatientRaw = latest?.patient ?? patientByAbha ?? null;
  const matchedPatient = matchedPatientRaw
    ? {
        id: matchedPatientRaw.id,
        mrn: matchedPatientRaw.mrn,
        name: `${matchedPatientRaw.firstName} ${matchedPatientRaw.lastName}`,
        abhaNumber: matchedPatientRaw.abhaNumber,
      }
    : null;

  let matchedPayer: PolicyVerificationResult["matchedPayer"] = selectedPayer ?? latest?.payer ?? null;
  if (!matchedPayer && check.schemeHint.includes("PM-JAY")) {
    matchedPayer = await prisma.insurancePayer.findFirst({
      where: { kind: "GOVERNMENT_PMJAY", active: true },
      select: { id: true, code: true, name: true, annualCapMinor: true },
    });
  } else if (!matchedPayer && check.schemeHint.includes("CGHS")) {
    matchedPayer = await prisma.insurancePayer.findFirst({
      where: { kind: "CGHS_ECHS", active: true },
      select: { id: true, code: true, name: true, annualCapMinor: true },
    });
  }

  const usedMinor = claims.filter((c) => c.status !== "REJECTED").reduce((s, c) => s + c.claimedMinor, 0);
  const cap = matchedPayer?.annualCapMinor ?? null;
  const remainingCapMinor = cap !== null ? Math.max(0, cap - usedMinor) : null;

  await audit({
    actor: asAuditActor(actor),
    action: "insurance.policy_verify",
    entityType: "InsuranceClaim",
    entityId: latest?.id,
    patientId: matchedPatient?.id,
    details: { valid: true, matches: claims.length, schemeHint: check.schemeHint },
  });

  return {
    valid: true,
    policyNumber: check.normalized,
    schemeHint: check.schemeHint,
    matchedPatient,
    matchedPayer,
    usedMinor,
    remainingCapMinor,
    claims: claims.map((c) => ({
      id: c.id,
      number: c.number,
      status: c.status,
      claimedMinor: c.claimedMinor,
      settledMinor: c.settledMinor,
      payerName: c.payer.name,
    })),
  };
}

/** Loads payers/TPAs, active claims, patients, and open invoices for insurance & PM-JAY coordination. */
export async function insuranceDashboard(actor: StaffActor, f: { status?: string; q?: string }) {
  await authorize(actor, "insurance.manage");
  const status = enumParam(ClaimStatus, f.status);
  const [payers, claims, patients, openInvoices] = await Promise.all([
    prisma.insurancePayer.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.insuranceClaim.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(f.q?.trim()
          ? {
              OR: [
                { number: { contains: f.q.trim(), mode: "insensitive" } },
                { policyNumber: { contains: f.q.trim(), mode: "insensitive" } },
                { patient: { firstName: { contains: f.q.trim(), mode: "insensitive" } } },
                { patient: { lastName: { contains: f.q.trim(), mode: "insensitive" } } },
                { patient: { mrn: { contains: f.q.trim(), mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 60,
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, abhaNumber: true } },
        payer: true,
        invoice: { select: { id: true, number: true, totalMinor: true, paidMinor: true, status: true } },
        admission: { select: { number: true } },
        visit: { select: { number: true } },
      },
    }),
    prisma.patient.findMany({ orderBy: { createdAt: "desc" }, take: 40, select: { id: true, mrn: true, firstName: true, lastName: true } }),
    prisma.invoice.findMany({
      where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
      orderBy: { issuedAt: "desc" },
      take: 40,
      include: { patient: { select: { id: true, mrn: true, firstName: true, lastName: true } } },
    }),
  ]);

  const totalClaimedMinor = claims.reduce((s, c) => s + c.claimedMinor, 0);
  const totalSettledMinor = claims.reduce((s, c) => s + c.settledMinor, 0);
  return { payers, claims, patients, openInvoices, summary: { totalClaimedMinor, totalSettledMinor } };
}

export const payerInput = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Z0-9-]+$/, "Use capitals, digits and dashes"),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(["GOVERNMENT_PMJAY", "PRIVATE_TPA", "CORPORATE", "CGHS_ECHS"]),
  annualCap: z.string().optional(),
  contactPhone: z.string().trim().max(24).optional(),
});

export async function createPayer(actor: StaffActor, raw: unknown) {
  await authorize(actor, "insurance.manage");
  const input = payerInput.parse(raw);
  const { currency } = await getLocale();
  const annualCapMinor = input.annualCap?.trim() ? parseMoneyToMinor(input.annualCap, currency) : null;
  if (input.annualCap?.trim() && (annualCapMinor === null || annualCapMinor <= 0)) {
    throw validationError("Invalid cap amount.", { annualCap: ["Enter a positive amount"] });
  }
  try {
    const p = await prisma.insurancePayer.create({
      data: {
        code: input.code,
        name: input.name,
        kind: input.kind,
        annualCapMinor,
        contactPhone: input.contactPhone || null,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "insurance.payer_create", entityType: "InsurancePayer", entityId: p.id });
    return p;
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("That payer code is already in use.", { code: ["Already in use"] });
    throw err;
  }
}

export const claimInput = z.object({
  patientId: z.string().min(1),
  payerId: z.string().min(1),
  invoiceId: z.string().optional(),
  policyNumber: z.string().trim().min(6, "Policy number must be at least 6 characters").max(40),
  abhaOrFamilyId: z.string().trim().max(60).optional(),
  claimType: z.enum(["CASHLESS", "REIMBURSEMENT", "PMJAY"]),
  claimedAmount: z.string().trim().min(1),
  tpaReference: z.string().trim().max(80).optional(),
});

/** Files a pre-authorization / cashless or PM-JAY ₹5L claim, checking policy format & annual cap compliance. */
export async function createClaim(actor: StaffActor, raw: unknown) {
  await authorize(actor, "insurance.manage");
  const input = claimInput.parse(raw);
  const policyCheck = validatePolicyNumber(input.policyNumber);
  if (!policyCheck.ok) {
    throw validationError(policyCheck.reason, { policyNumber: [policyCheck.reason] });
  }
  const { currency } = await getLocale();
  const claimedMinor = parseMoneyToMinor(input.claimedAmount, currency);
  if (claimedMinor === null || claimedMinor <= 0) throw validationError("Enter a valid claimed amount.", { claimedAmount: ["Invalid amount"] });

  const [patient, payer, invoice] = await Promise.all([
    prisma.patient.findUnique({ where: { id: input.patientId } }),
    prisma.insurancePayer.findUnique({ where: { id: input.payerId } }),
    input.invoiceId ? prisma.invoice.findUnique({ where: { id: input.invoiceId } }) : null,
  ]);
  if (!patient) throw notFoundError("Patient");
  if (!payer || !payer.active) throw notFoundError("Insurance payer");
  if (input.invoiceId && (!invoice || invoice.patientId !== patient.id)) {
    throw validationError("Selected invoice does not belong to this patient.");
  }

  return prisma.$transaction(async (tx) => {
    // Lock the patient row so concurrent claims against the same payer cannot exceed the annual cap.
    await tx.$executeRaw`SELECT id FROM "Patient" WHERE id = ${patient.id} FOR UPDATE`;
    if (payer.annualCapMinor) {
      const existingUsed = await tx.insuranceClaim.aggregate({
        where: { patientId: patient.id, payerId: payer.id, status: { not: "REJECTED" } },
        _sum: { claimedMinor: true },
      });
      const totalAfter = (existingUsed._sum.claimedMinor ?? 0) + claimedMinor;
      if (totalAfter > payer.annualCapMinor) {
        throw stateError(`Claim exceeds ${payer.name} annual benefit cap.`);
      }
    }

    const claim = await tx.insuranceClaim.create({
      data: {
        number: await nextNumber(tx, "claim_seq"),
        patientId: patient.id,
        payerId: payer.id,
        invoiceId: invoice?.id ?? null,
        visitId: invoice?.visitId ?? null,
        admissionId: invoice?.admissionId ?? null,
        policyNumber: policyCheck.normalized,
        abhaOrFamilyId: input.abhaOrFamilyId || patient.abhaNumber || null,
        claimType: input.claimType,
        claimedMinor,
        tpaReference: input.tpaReference || null,
        coordinatorId: actor.staffId,
        submittedAt: new Date(),
      },
    });
    await audit({ actor: asAuditActor(actor), action: "insurance.claim_create", entityType: "InsuranceClaim", entityId: claim.id, patientId: patient.id, details: { number: claim.number, claimedMinor } }, tx);
    return claim;
  });
}

export const updateClaimInput = z.object({
  status: z.enum(["PRE_AUTH_APPROVED", "CLAIM_SUBMITTED", "UNDER_QUERY", "SETTLED", "REJECTED"]),
  approvedAmount: z.string().optional(),
  settledAmount: z.string().optional(),
  coPayAmount: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

/** Transitions an insurance claim; settling an invoice-linked claim automatically posts an INSURANCE payment. */
export async function updateClaim(actor: StaffActor, claimId: string, raw: unknown) {
  await authorize(actor, "insurance.manage", { entityType: "InsuranceClaim", entityId: claimId });
  const input = updateClaimInput.parse(raw);
  const { currency } = await getLocale();

  const claim = await prisma.insuranceClaim.findUnique({ where: { id: claimId }, include: { payer: true } });
  if (!claim) throw notFoundError("Insurance claim");
  if (claim.status === "SETTLED" || claim.status === "REJECTED") {
    throw stateError("Finalized claims (settled or rejected) cannot be changed.");
  }

  const parseOpt = (s?: string) => {
    if (!s?.trim()) return undefined;
    const v = parseMoneyToMinor(s, currency);
    if (v === null || v < 0) throw validationError("Enter a valid amount.");
    return v;
  };
  const approvedMinor = parseOpt(input.approvedAmount) ?? claim.approvedMinor;
  const settledMinor = parseOpt(input.settledAmount) ?? (input.status === "SETTLED" ? approvedMinor || claim.claimedMinor : claim.settledMinor);
  const coPayMinor = parseOpt(input.coPayAmount) ?? claim.coPayMinor;

  if (approvedMinor > claim.claimedMinor) {
    throw validationError("Approved amount cannot exceed the claimed amount.", { approvedAmount: ["Exceeds claimed amount"] });
  }
  if (settledMinor > claim.claimedMinor) {
    throw validationError("Settled amount cannot exceed the claimed amount.", { settledAmount: ["Exceeds claimed amount"] });
  }
  if (claim.payer.annualCapMinor !== null && settledMinor > claim.payer.annualCapMinor) {
    throw stateError(`Settled amount exceeds ${claim.payer.name} annual benefit cap.`);
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.insuranceClaim.updateMany({
      where: { id: claimId, status: { notIn: ["SETTLED", "REJECTED"] } },
      data: {
        status: input.status,
        approvedMinor,
        settledMinor: input.status === "SETTLED" ? settledMinor : claim.settledMinor,
        coPayMinor,
        queryNotes: input.status === "UNDER_QUERY" ? input.notes || claim.queryNotes : claim.queryNotes,
        rejectionReason: input.status === "REJECTED" ? input.notes || "Rejected by TPA" : claim.rejectionReason,
        settledAt: input.status === "SETTLED" ? new Date() : claim.settledAt,
      },
    });
    if (updated.count === 0) throw stateError("Finalized claims (settled or rejected) cannot be changed.");

    if (input.status === "SETTLED" && claim.invoiceId && settledMinor > 0) {
      const inv = await tx.invoice.findUnique({ where: { id: claim.invoiceId } });
      if (inv && inv.status !== "VOID") {
        const balance = inv.totalMinor - inv.paidMinor;
        const payAmt = Math.min(settledMinor, balance);
        if (payAmt > 0) {
          const newPaid = inv.paidMinor + payAmt;
          await tx.payment.create({
            data: {
              receiptNumber: await nextNumber(tx, "receipt_seq"),
              invoiceId: inv.id,
              patientId: inv.patientId,
              amountMinor: payAmt,
              method: "INSURANCE",
              reference: `${claim.payer.code} · ${claim.number}`,
              receivedById: actor.userId,
              idempotencyKey: `INS_SETTLE:${claim.id}`,
            },
          });
          await tx.invoice.update({
            where: { id: inv.id },
            data: { paidMinor: newPaid, status: newPaid >= inv.totalMinor ? "PAID" : "PARTIALLY_PAID" },
          });
        }
      }
    }
    await audit({ actor: asAuditActor(actor), action: `insurance.claim_${input.status.toLowerCase()}`, entityType: "InsuranceClaim", entityId: claimId, patientId: claim.patientId }, tx);
  });
}
