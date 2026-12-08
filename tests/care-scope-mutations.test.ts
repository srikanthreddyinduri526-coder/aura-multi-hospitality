// Regression tests for the care-scope findings of the 2026-12-08 security assessment
// (SEC-01 transfer, SEC-02 care-team self-assignment, SEC-03 admission detail / banner).
import { beforeAll, describe, expect, it } from "vitest";
import { expectDomainError, prisma, staff } from "./support/fixtures";
import { assertChartAccess } from "@/server/scope";
import * as ip from "@/server/services/inpatient";
import { getPatientBanner } from "@/server/services/patients";

async function activeAdmission(lastName: string) {
  return prisma.admission.findFirstOrThrow({
    where: { status: "ACTIVE", patient: { lastName } },
    include: { bedAssignments: { where: { endedAt: null } } },
  });
}

describe("care scope on inpatient changes", () => {
  let icuAdm: Awaited<ReturnType<typeof activeAdmission>>;
  let wardAdm: Awaited<ReturnType<typeof activeAdmission>>;
  beforeAll(async () => {
    icuAdm = await activeAdmission("George"); // Intensive Care, attending Dr. Bose
    wardAdm = await activeAdmission("Singh"); // General Ward A, attending Dr. Mehta
  });

  it("SEC-01: a ward nurse cannot move a patient admitted to a ward they are not assigned to", async () => {
    const nurse = await staff("nurse@riverbend.test");
    const freeBed = await prisma.bed.findFirstOrThrow({ where: { outOfService: false, assignments: { none: { endedAt: null } } } });
    await expectDomainError(ip.transferBed(nurse, icuAdm.id, { bedId: freeBed.id, reason: "probe" }), "FORBIDDEN");
    const still = await prisma.bedAssignment.findFirstOrThrow({ where: { admissionId: icuAdm.id, endedAt: null } });
    expect(still.bedId).toBe(icuAdm.bedAssignments[0].bedId);
    const denial = await prisma.auditEvent.findFirst({ where: { action: "chart.access", outcome: "DENIED", patientId: icuAdm.patientId }, orderBy: { at: "desc" } });
    expect(denial).not.toBeNull();
  });

  it("SEC-01: within scope the transfer passes the scope gate (front desk works hospital-wide)", async () => {
    const nurse = await staff("nurse@riverbend.test");
    const sameBed = { bedId: wardAdm.bedAssignments[0].bedId, reason: "probe" };
    const e1 = await expectDomainError(ip.transferBed(nurse, wardAdm.id, sameBed), "VALIDATION");
    expect(e1.message).toMatch(/already in that bed/);
    const reception = await staff("reception@riverbend.test");
    const e2 = await expectDomainError(ip.transferBed(reception, icuAdm.id, { bedId: icuAdm.bedAssignments[0].bedId, reason: "probe" }), "VALIDATION");
    expect(e2.message).toMatch(/already in that bed/);
  });

  it("SEC-02: a doctor cannot add themselves to the care team of a patient outside their scope", async () => {
    const mehta = await staff("dr.mehta@riverbend.test");
    await expectDomainError(assertChartAccess(mehta, icuAdm.patientId), "FORBIDDEN");
    await expectDomainError(ip.addCareTeamMember(mehta, icuAdm.id, mehta.staffId, "Consultant"), "FORBIDDEN");
    const row = await prisma.admissionCareTeam.findUnique({ where: { admissionId_staffId: { admissionId: icuAdm.id, staffId: mehta.staffId } } });
    expect(row).toBeNull();
    await expectDomainError(assertChartAccess(mehta, icuAdm.patientId), "FORBIDDEN");
  });

  it("SEC-02: only active clinicians can join a care team", async () => {
    const mehta = await staff("dr.mehta@riverbend.test");
    const cashier = await prisma.staffProfile.findFirstOrThrow({ where: { user: { email: "cashier@riverbend.test" } } });
    await expectDomainError(ip.addCareTeamMember(mehta, wardAdm.id, cashier.id, "Helper"), "VALIDATION");
    await expectDomainError(ip.addCareTeamMember(mehta, wardAdm.id, "no-such-staff", "Helper"), "VALIDATION");
  });

  it("SEC-03: admission details and the patient banner follow patient-search visibility", async () => {
    const nurse = await staff("nurse@riverbend.test");
    const mehta = await staff("dr.mehta@riverbend.test");
    await expectDomainError(ip.getAdmissionDetail(nurse, icuAdm.id), "FORBIDDEN");
    await expectDomainError(ip.getAdmissionDetail(mehta, icuAdm.id), "FORBIDDEN");
    await expectDomainError(getPatientBanner(mehta, icuAdm.patientId), "NOT_FOUND");
    // controls: in scope, and front desk / billing see every admission
    expect((await ip.getAdmissionDetail(nurse, wardAdm.id)).adm.id).toBe(wardAdm.id);
    expect((await ip.getAdmissionDetail(await staff("reception@riverbend.test"), icuAdm.id)).adm.id).toBe(icuAdm.id);
    expect((await ip.getAdmissionDetail(await staff("cashier@riverbend.test"), icuAdm.id)).adm.id).toBe(icuAdm.id);
    expect((await getPatientBanner(mehta, wardAdm.patientId)).id).toBe(wardAdm.patientId);
  });
});
