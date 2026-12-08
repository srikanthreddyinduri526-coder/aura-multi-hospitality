import { describe, expect, it } from "vitest";
import { permissionsFor, ROLE_PERMISSIONS, ROLES } from "@/lib/permissions";
import { navFor } from "@/components/staff-nav";
import { expectDomainError, prisma, staff } from "./support/fixtures";
import * as clinical from "@/server/services/clinical";
import * as rad from "@/server/services/radiology";
import * as inv from "@/server/services/inventory";
import * as ins from "@/server/services/insurance";
import * as fin from "@/server/services/finance";
import * as surg from "@/server/services/surgery";
import * as net from "@/server/services/network";
import * as sec from "@/server/services/security";
import * as hr from "@/server/services/hr";

describe("AURA role permissions & navigation", () => {
  it("defines permissions and navigation for every demo role", () => {
    for (const r of ROLES) {
      expect(ROLE_PERMISSIONS[r].length).toBeGreaterThan(0);
      const nav = navFor(permissionsFor([r]));
      expect(nav.length).toBeGreaterThan(0);
    }
  });

  it("branch manager has read-only supervision without mutation permissions", () => {
    const perms = permissionsFor(["BRANCH_MANAGER"]);
    expect(perms.has("branch.view")).toBe(true);
    expect(perms.has("branch.manage")).toBe(false);
    expect(perms.has("tariff.manage")).toBe(false);
    expect(perms.has("chart.view")).toBe(false);
    expect(perms.has("admin.config")).toBe(false);
  });

  it("non-clinical demo roles cannot open patient charts", async () => {
    const aarav = await prisma.patient.findFirstOrThrow({ where: { email: "patient.demo@aurahospital.com" } });
    for (const email of [
      "admin.demo@aurahospital.com",
      "branch.manager@aurahospital.com",
      "radiology.demo@aurahospital.com",
      "inventory.demo@aurahospital.com",
      "finance.manager@aurahospital.com",
      "investment.demo@aurahospital.com",
      "insurance.demo@aurahospital.com",
      "hr.manager@aurahospital.com",
      "procurement.demo@aurahospital.com",
    ]) {
      const actor = await staff(email);
      await expectDomainError(clinical.getChart(actor, aarav.id), "FORBIDDEN");
    }
  });
});

describe("AURA extended modules domain workflows", () => {
  it("radiology worklist exposes identification fields only", async () => {
    const radTech = await staff("radiology.demo@aurahospital.com");
    const q = await rad.radiologyQueue(radTech, { status: "ALL" });
    expect(q.rows.length).toBeGreaterThan(0);
    const p = q.rows[0].patient as Record<string, unknown>;
    expect(Object.keys(p).sort()).toEqual(["dateOfBirth", "firstName", "id", "lastName", "mrn", "sex"]);
  });

  it("branch manager cannot mutate hospital branches or tariffs", async () => {
    const bm = await staff("branch.manager@aurahospital.com");
    await expectDomainError(
      net.saveBranch(bm, null, { code: "TST-01", name: "Test Branch", city: "City", state: "State", bedCapacity: 20 }),
      "FORBIDDEN",
    );
  });

  it("inventory refuses issuing more stock than available", async () => {
    const mgr = await staff("inventory.demo@aurahospital.com");
    const item = await prisma.inventoryItem.findFirstOrThrow();
    await expectDomainError(
      inv.recordInventoryMovement(mgr, {
        itemId: item.id,
        type: "ISSUE",
        quantity: item.quantityOnHand + 500,
        reason: "Over-issue test",
      }),
      "STATE",
    );
  });

  it("finance refuses posting a journal entry with the same debit and credit account", async () => {
    const fm = await staff("finance.manager@aurahospital.com");
    const acc = await prisma.ledgerAccount.findFirstOrThrow();
    await expectDomainError(
      fin.postJournalEntry(fm, {
        entryDate: "2026-12-08",
        description: "Self balancing test",
        debitAccountId: acc.id,
        creditAccountId: acc.id,
        amount: "100",
      }),
      "VALIDATION",
    );
  });

  it("PM-JAY claim enforces the ₹5L annual cap", async () => {
    const coord = await staff("insurance.demo@aurahospital.com");
    const pmjay = await prisma.insurancePayer.findFirstOrThrow({ where: { code: "PMJAY" } });
    const aarav = await prisma.patient.findFirstOrThrow({ where: { email: "patient.demo@aurahospital.com" } });
    await expectDomainError(
      ins.createClaim(coord, {
        patientId: aarav.id,
        payerId: pmjay.id,
        policyNumber: `PMJAY-TS-${Math.floor(100000 + Math.random() * 899999)}`,
        claimType: "PMJAY",
        claimedAmount: "600000",
      }),
      "STATE",
    );
  });

  it("insurance coordinator can verify real TPA and PM-JAY policy numbers and reject invalid ones", async () => {
    const coord = await staff("insurance.demo@aurahospital.com");
    const existing = await ins.verifyPolicyNumber(coord, "STAR-HYD-992104");
    expect(existing.valid).toBe(true);
    expect(existing.schemeHint).toContain("Star Health");
    expect(existing.matchedPatient?.mrn).toBeTruthy();
    expect(existing.claims.length).toBeGreaterThan(0);

    const externalReal = await ins.verifyPolicyNumber(coord, "P/161114/01/2026/004821");
    expect(externalReal.valid).toBe(true);
    expect(externalReal.schemeHint).toContain("Star Health");

    const invalid = await ins.verifyPolicyNumber(coord, "000000");
    expect(invalid.valid).toBe(false);
    expect(invalid.reason).toBeTruthy();
  });

  it("surgery refuses starting IN_SURGERY without WHO checklist", async () => {
    const surgeon = await staff("surgeon.drsharma@hospital.com");
    const scheduled = await prisma.surgicalCase.findFirstOrThrow({ where: { status: "SCHEDULED", whoChecklistDone: false } });
    await surg.transitionSurgeryStatus(surgeon, scheduled.id, { nextStatus: "PRE_OP", whoChecklistDone: false });
    await expectDomainError(
      surg.transitionSurgeryStatus(surgeon, scheduled.id, { nextStatus: "IN_SURGERY", whoChecklistDone: false }),
      "STATE",
    );
  });

  it("enforces care scope on surgical cases, step-up on invite revocation, claim bounds, and payroll separation of duties", async () => {
    const baseSurgeon = await staff("surgeon.drsharma@hospital.com");
    const restrictedSurgeon = { ...baseSurgeon, careScope: "ASSIGNED" as const, departmentId: null, wardIds: [] };
    const unassignedPatient = await prisma.patient.findFirstOrThrow({
      where: {
        visits: { none: { clinicianId: baseSurgeon.staffId } },
        appointments: { none: { clinicianId: baseSurgeon.staffId } },
        admissions: { none: { attendingId: baseSurgeon.staffId } },
      },
    });
    const theatre = await prisma.operatingTheatre.findFirstOrThrow({ where: { active: true } });
    await expectDomainError(
      surg.scheduleSurgery(restrictedSurgeon, {
        patientId: unassignedPatient.id,
        theatreId: theatre.id,
        procedureName: "Scope check test",
        specialty: "Surgery",
        priority: "ROUTINE",
        leadSurgeonId: baseSurgeon.staffId,
        scheduledStart: "2026-12-20T10:00",
        durationMinutes: 60,
      }),
      "FORBIDDEN",
    );

    const anyCase = await prisma.surgicalCase.findFirstOrThrow({
      where: {
        patient: {
          visits: { none: { clinicianId: baseSurgeon.staffId } },
          appointments: { none: { clinicianId: baseSurgeon.staffId } },
          admissions: { none: { attendingId: baseSurgeon.staffId } },
        },
      },
    });
    await expectDomainError(surg.getSurgicalCase(restrictedSurgeon, anyCase.id), "FORBIDDEN");

    const coord = await staff("insurance.demo@aurahospital.com");
    await expectDomainError(
      ins.createPayer(coord, { code: "ZERO-CAP", name: "Zero Cap Payer", kind: "PRIVATE_TPA", annualCap: "0" }),
      "VALIDATION",
    );
    const openClaim = await prisma.insuranceClaim.findFirstOrThrow({
      where: { status: { notIn: ["SETTLED", "REJECTED"] } },
    });
    await expectDomainError(
      ins.updateClaim(coord, openClaim.id, {
        status: "PRE_AUTH_APPROVED",
        approvedAmount: String(Math.ceil(openClaim.claimedMinor / 100) + 500),
      }),
      "VALIDATION",
    );

    const adminNoStepUp = await staff("admin.demo@aurahospital.com");
    await expectDomainError(sec.revokeStaffInvitation(adminNoStepUp, "nonexistent-invite"), "FORBIDDEN");

    const hrMgr = await staff("hr.manager@aurahospital.com");
    await expectDomainError(
      hr.saveEmployeeRecord(hrMgr, {
        staffId: adminNoStepUp.staffId,
        employeeCode: "EMP-ZERO",
        designation: "Test",
        employmentType: "FULL_TIME",
        joiningDate: "2026-01-01",
        baseSalary: "0",
      }),
      "VALIDATION",
    );
    const draftRun = await prisma.payrollRun.findFirst({ where: { status: "DRAFT" } })
      ?? await hr.generatePayrollRun(hrMgr, 2027, 1);
    const creator = await prisma.user.findUniqueOrThrow({ where: { id: draftRun.generatedById } });
    const creatorActor = await staff(creator.email);
    await expectDomainError(hr.advancePayrollRun(creatorActor, draftRun.id, "APPROVED"), "FORBIDDEN");
  });
});
